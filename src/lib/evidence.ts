/**
 * Evidence check (Architecture §6.3.6). Each sentence of an answer is tagged:
 *   ❌ if a deterministic rule fails:
 *      number rule   — a number that appears nowhere in the evidence, metrics, Case File or question
 *      ID rule       — a row ID that is not in the evidence, metrics, Case File or question
 *      row-fact rule — an ID stated with a severity / status / priority / flaky that its row contradicts
 *   else by similarity to the evidence rows, metrics lines and recalled Case File entries:
 *      ✅ ≥ evidenceOk · ⚠ ≥ evidenceWeak · ❌ below
 *   Questions, "No evidence on record" and short sentences without IDs or numbers are neutral.
 * More than 1/3 ❌ (of non-neutral sentences) = low quality → one strict retry, never saved.
 */
import type { CaseFileEntry, DefectRow, ReleaseRows, RequirementRow, TestRow, VectorBlock } from './schemas';
import { dot, vectorOf } from './similarity';

export type EvidenceTag = 'supported' | 'weak' | 'unsupported' | 'neutral';

export interface SentenceCheck {
  text: string;
  tag: EvidenceTag;
  /** Best similarity (when computed). */
  score?: number;
  /** Closest source (row ID, METRICS or CASE FILE). */
  best?: string;
  rule?: 'number' | 'id' | 'fact' | 'similarity';
  detail?: string;
}

export interface EvidenceResult {
  sentences: SentenceCheck[];
  unsupported: number;
  counted: number;
  fraction: number;
  quality: 'ok' | 'low';
}

export const LOW_QUALITY_FRACTION = 1 / 3;

const ID_RE = /\b(REQ|TC|BUG)-\d+\b/gi;
const LIST_MARK = /^\s*(?:[-*•]|\d+[.)])\s+/;

/* ---------------- splitting ---------------- */

/** Sentences of an answer: one per line, then at . ! ? followed by space and a capital, digit or non-Latin letter. */
export function splitSentences(text: string): string[] {
  return text
    .split(/\n+/)
    .map((l) => l.replace(LIST_MARK, '').trim())
    .filter(Boolean)
    .flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(\[]|[^\u0000-\u007F])/))
    .map((s) => s.trim())
    .filter(Boolean);
}

/* ---------------- numbers ---------------- */

export function idsIn(text: string): string[] {
  return [...new Set((text.match(ID_RE) ?? []).map((x) => x.toUpperCase()))];
}

/** Numbers stated in text, normalised ("86.50" → "86.5"), ignoring row IDs and priorities (P1). */
export function numbersIn(text: string): string[] {
  const clean = text
    .replace(ID_RE, ' ')
    .replace(/\bP[1-3]\b/gi, ' ')
    .replace(/(\d),(\d{3})\b/g, '$1$2');
  return [...new Set((clean.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(parseFloat(n))))];
}

/* ---------------- row facts ---------------- */

type Kind = 'requirement' | 'test' | 'defect';
interface Fact {
  re: RegExp;
  kind: Kind;
  check: (row: RequirementRow | TestRow | DefectRow) => boolean;
  label: string;
  /** Text of the row's actual value, for the detail message. */
  actual: (row: RequirementRow | TestRow | DefectRow) => string;
}

const sev = (v: DefectRow['severity']): Fact => ({
  re: new RegExp(`\\b${v}s?\\b`, 'gi'),
  kind: 'defect',
  check: (r) => (r as DefectRow).severity === v,
  label: v,
  actual: (r) => (r as DefectRow).severity,
});
const dstat = (v: DefectRow['status'], words: string): Fact => ({
  re: new RegExp(`\\b(${words})\\b`, 'gi'),
  kind: 'defect',
  check: (r) => (r as DefectRow).status === v,
  label: v,
  actual: (r) => (r as DefectRow).status,
});
const tstat = (v: TestRow['status'], words: string): Fact => ({
  re: new RegExp(`\\b(${words})\\b`, 'gi'),
  kind: 'test',
  check: (r) => (r as TestRow).status === v,
  label: v,
  actual: (r) => (r as TestRow).status,
});

const FACTS: Fact[] = [
  sev('Blocker'),
  sev('Critical'),
  sev('Major'),
  sev('Minor'),
  dstat('Open', 'open'),
  dstat('Fixed', 'fixed|resolved'),
  dstat('Closed', 'closed'),
  dstat('Deferred', 'deferred'),
  tstat('Not Run', 'not run|not been run'),
  tstat('Pass', '(?:pass|passed|passes|passing)(?!\\s+rate)'),
  tstat('Fail', '(?:fail|failed|fails|failing)(?!\\s+rate)'),
  tstat('Blocked', 'blocked'),
  { re: /\bflaky\b/gi, kind: 'test', check: (r) => (r as TestRow).flaky, label: 'flaky', actual: (r) => ((r as TestRow).flaky ? 'flaky' : 'not flaky') },
  ...(['P1', 'P2', 'P3'] as const).map(
    (p): Fact => ({
      re: new RegExp(`\\b${p}\\b`, 'g'),
      kind: 'requirement',
      check: (r) => (r as RequirementRow).priority === p,
      label: p,
      actual: (r) => (r as RequirementRow).priority,
    }),
  ),
];

const NEGATION = /\b(not|never|no longer|isn't|aren't|wasn't|weren't|hasn't|haven't|non)\s+(?:\w+\s+)?$/i;
/** A condition or modal before the fact word means it is not stated as fact ("until BUG-77 is fixed", "must be fixed"). */
const CONDITIONAL = /\b(until|unless|once|if|when|whenever|before|after|as soon as)\b/i;
const MODAL = /\b(must|should|shall|needs? to|has to|have to|will|would|could|can|may|might|to|be)\s+(?:\w+\s+)?$/i;
const FILLER = /^(?:\s|[:(,]|defects?|bugs?|tests?|requirements?|including|includes?|include|like|namely|such as)*$/i;

export interface RowIndex {
  kindOf: Map<string, Kind>;
  row: Map<string, RequirementRow | TestRow | DefectRow>;
}

export function rowIndex(rows: ReleaseRows): RowIndex {
  const kindOf = new Map<string, Kind>();
  const row = new Map<string, RequirementRow | TestRow | DefectRow>();
  for (const r of rows.requirements) kindOf.set(r.req_id, 'requirement'), row.set(r.req_id, r);
  for (const t of rows.tests) kindOf.set(t.test_id, 'test'), row.set(t.test_id, t);
  for (const d of rows.defects) kindOf.set(d.bug_id, 'defect'), row.set(d.bug_id, d);
  return { kindOf, row };
}

/**
 * Row-fact rule. Each fact word is attached to an ID of the matching kind in the same clause:
 * the ID right after it ("Critical BUG-77", "open defects including BUG-77"), else the nearest
 * ID before it ("BUG-77 is Critical"), else the nearest after it. Negated words ("not fixed")
 * claim the opposite.
 */
export function factViolation(sentence: string, idx: RowIndex): string | undefined {
  for (const clause of sentence.split(';')) {
    const ids = [...clause.matchAll(ID_RE)].map((m) => ({ id: m[0].toUpperCase(), start: m.index!, end: m.index! + m[0].length }));
    if (!ids.length) continue;
    for (const fact of FACTS) {
      for (const m of clause.matchAll(fact.re)) {
        const at = m.index!;
        const end = at + m[0].length;
        const ofKind = ids.filter((x) => idx.kindOf.get(x.id) === fact.kind);
        if (!ofKind.length) continue;
        const after = ofKind.find((x) => x.start >= end && FILLER.test(clause.slice(end, x.start)));
        const before = [...ofKind].reverse().find((x) => x.end <= at);
        const target = after ?? before ?? ofKind.find((x) => x.start >= end);
        if (!target) continue;
        // conditions ("until BUG-77 is fixed") and modals ("must be fixed") are not claims
        const lead = clause.slice(0, Math.min(at, target.start));
        if (CONDITIONAL.test(lead.slice(Math.max(0, lead.length - 40))) || MODAL.test(clause.slice(Math.max(0, at - 25), at))) continue;
        const row = idx.row.get(target.id)!;
        const negated = fact.label !== 'Not Run' && NEGATION.test(clause.slice(Math.max(0, at - 20), at));
        const holds = fact.check(row);
        if (negated ? holds : !holds) {
          if (negated || fact.label === 'flaky') return `${target.id} is ${fact.actual(row)}`;
          return `${target.id} is ${fact.actual(row)}, not ${fact.label}`;
        }
      }
    }
  }
  return undefined;
}

/* ---------------- the check ---------------- */

export interface EvidenceSources {
  question: string;
  /** Evidence row IDs given to the model. */
  evidenceIds: string[];
  rows: ReleaseRows;
  rowVectors?: VectorBlock;
  /** METRICS block (one fact per line). */
  metricsText: string;
  /** Extra fact lines the model was given (e.g. verdict criteria); treated like METRICS. */
  extraLines?: string[];
  caseFile?: { entries: CaseFileEntry[]; vectors?: VectorBlock };
}

export interface EvidenceOptions {
  ok: number;
  weak: number;
  embedDocs: (texts: string[]) => Promise<ArrayLike<number>[]>;
}

export function isNeutral(sentence: string): boolean {
  if (/no evidence on record/i.test(sentence)) return true;
  if (/\?\s*$/.test(sentence)) return true;
  return sentence.split(/\s+/).length <= 4 && !idsIn(sentence).length && !numbersIn(sentence).length;
}

export async function checkEvidence(answer: string, src: EvidenceSources, opts: EvidenceOptions): Promise<EvidenceResult> {
  const sentences = splitSentences(answer);
  const idx = rowIndex(src.rows);
  const factLines = [...src.metricsText.split('\n'), ...(src.extraLines ?? [])].map((l) => l.trim()).filter(Boolean);
  const cfTexts = src.caseFile?.entries.map((e) => e.text) ?? [];
  const evidenceTexts = src.evidenceIds.map((id) => idx.row.get(id)).filter(Boolean);
  const sourceText = [src.question, ...factLines, ...cfTexts, ...evidenceTexts.map((r) => JSON.stringify(r))].join('\n');
  const allowedNumbers = new Set(numbersIn(sourceText));
  const allowedIds = new Set([...src.evidenceIds, ...idsIn(sourceText)]);

  const checks: SentenceCheck[] = sentences.map((text) => {
    if (isNeutral(text)) return { text, tag: 'neutral' };
    const badNumber = numbersIn(text).find((n) => !allowedNumbers.has(n));
    if (badNumber) return { text, tag: 'unsupported', rule: 'number', detail: `${badNumber} is not in the release data` };
    const badId = idsIn(text).find((id) => !allowedIds.has(id));
    if (badId) return { text, tag: 'unsupported', rule: 'id', detail: idx.row.has(badId) ? `${badId} was not among the rows given` : `${badId} is not in this release` };
    const fact = factViolation(text, idx);
    if (fact) return { text, tag: 'unsupported', rule: 'fact', detail: fact };
    return { text, tag: 'weak' }; // similarity decides below
  });

  const toScore = checks.filter((c) => c.tag === 'weak');
  if (toScore.length) {
    const sources: { label: string; vector: ArrayLike<number> }[] = [];
    for (const id of src.evidenceIds) {
      const v = src.rowVectors && vectorOf(src.rowVectors, id);
      if (v) sources.push({ label: id, vector: v });
    }
    for (const e of src.caseFile?.entries ?? []) {
      const v = src.caseFile?.vectors && vectorOf(src.caseFile.vectors, e.id);
      if (v) sources.push({ label: 'CASE FILE', vector: v });
    }
    const vecs = await opts.embedDocs([...toScore.map((c) => c.text), ...factLines]);
    const sentenceVecs = vecs.slice(0, toScore.length);
    factLines.forEach((_, i) => sources.push({ label: 'METRICS', vector: vecs[toScore.length + i] }));
    toScore.forEach((c, i) => {
      let best = { score: -1, label: '' };
      for (const s of sources) {
        if (s.vector.length !== sentenceVecs[i].length) continue;
        const score = dot(sentenceVecs[i], s.vector);
        if (score > best.score) best = { score, label: s.label };
      }
      c.score = best.score;
      c.best = best.label || undefined;
      c.tag = best.score >= opts.ok ? 'supported' : best.score >= opts.weak ? 'weak' : 'unsupported';
      if (c.tag === 'unsupported') {
        c.rule = 'similarity';
        c.detail = `closest source scored ${best.score.toFixed(2)}`;
      }
    });
  }

  const counted = checks.filter((c) => c.tag !== 'neutral').length;
  const unsupported = checks.filter((c) => c.tag === 'unsupported').length;
  const fraction = counted ? unsupported / counted : 0;
  return { sentences: checks, unsupported, counted, fraction, quality: fraction > LOW_QUALITY_FRACTION ? 'low' : 'ok' };
}

export const TAG_UI: Record<EvidenceTag, { icon: string; text: string }> = {
  supported: { icon: '✅', text: 'Supported' },
  weak: { icon: '⚠', text: 'Weak support' },
  unsupported: { icon: '❌', text: 'No evidence on record' },
  neutral: { icon: '·', text: 'Not a claim' },
};
