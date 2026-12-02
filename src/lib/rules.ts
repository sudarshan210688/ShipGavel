/**
 * Verdict rules (Architecture §6.4). The verdict is decided here, never by the AI.
 *
 *   NO-GO          if any enabled NO-GO rule is triggered
 *   GO             if at least one GO rule is enabled, every enabled GO rule holds
 *                  and no NO-GO rule is triggered
 *   CONDITIONAL GO otherwise
 */
import { z } from 'zod';
import type { Metrics } from './metrics';

export const RULE_METRICS = ['pass_rate', 'execution_rate', 'uncovered_pct', 'open_blockers', 'open_criticals'] as const;
export const RuleMetric = z.enum(RULE_METRICS);
export type RuleMetric = z.infer<typeof RuleMetric>;

export const RULE_OPS = ['>', '>=', '<', '<=', '=='] as const;
export const RuleOp = z.enum(RULE_OPS);
export type RuleOp = z.infer<typeof RuleOp>;

export const Rule = z.object({
  id: z.string().min(1),
  metric: RuleMetric,
  op: RuleOp,
  value: z.number().finite().nonnegative(),
  enabled: z.boolean(),
});
export type Rule = z.infer<typeof Rule>;

export const RuleSet = z.object({
  /** Any enabled rule that is true → NO-GO. */
  noGo: z.array(Rule),
  /** All enabled rules true → GO. */
  go: z.array(Rule),
});
export type RuleSet = z.infer<typeof RuleSet>;

export const DEFAULT_RULES: RuleSet = {
  noGo: [
    { id: 'nogo-blockers', metric: 'open_blockers', op: '>', value: 0, enabled: true },
    { id: 'nogo-criticals', metric: 'open_criticals', op: '>', value: 0, enabled: true },
    { id: 'nogo-pass-rate', metric: 'pass_rate', op: '<', value: 85, enabled: true },
  ],
  go: [
    { id: 'go-pass-rate', metric: 'pass_rate', op: '>=', value: 95, enabled: true },
    { id: 'go-uncovered', metric: 'uncovered_pct', op: '<=', value: 5, enabled: true },
  ],
};

export const METRIC_LABELS: Record<RuleMetric, { name: string; percent: boolean }> = {
  pass_rate: { name: 'Pass rate', percent: true },
  execution_rate: { name: 'Execution rate', percent: true },
  uncovered_pct: { name: 'Uncovered requirements', percent: true },
  open_blockers: { name: 'Open Blocker defects', percent: false },
  open_criticals: { name: 'Open Critical defects', percent: false },
};

export type Verdict = 'GO' | 'CONDITIONAL GO' | 'NO-GO';

export interface Criterion {
  rule: Rule;
  group: 'noGo' | 'go';
  /** The rule condition evaluated on the metrics. */
  conditionTrue: boolean;
  /** NO-GO rule: met = not triggered. GO rule: met = condition holds. Disabled → undefined. */
  met?: boolean;
  actual: number;
  text: string;
}

export interface Evaluation {
  verdict: Verdict;
  criteria: Criterion[];
  notes: string[];
}

export const NO_GO_RULE_ON = 'No GO rule is on: the verdict cannot be GO.';

export const formatMetric = (metric: RuleMetric, v: number) => (METRIC_LABELS[metric].percent ? `${v.toFixed(1)}%` : String(v));

export function ruleText(rule: Rule): string {
  const m = METRIC_LABELS[rule.metric];
  return `${m.name} ${rule.op} ${m.percent ? `${rule.value}%` : rule.value}`;
}

export function compare(actual: number, op: RuleOp, value: number): boolean {
  switch (op) {
    case '>':
      return actual > value;
    case '>=':
      return actual >= value;
    case '<':
      return actual < value;
    case '<=':
      return actual <= value;
    case '==':
      return actual === value;
  }
}

export function evaluate(metrics: Metrics, rules: RuleSet): Evaluation {
  const criteria: Criterion[] = [];
  for (const group of ['noGo', 'go'] as const) {
    for (const rule of rules[group]) {
      const actual = metrics[rule.metric];
      const conditionTrue = compare(actual, rule.op, rule.value);
      criteria.push({
        rule,
        group,
        conditionTrue,
        met: rule.enabled ? (group === 'noGo' ? !conditionTrue : conditionTrue) : undefined,
        actual,
        text: ruleText(rule),
      });
    }
  }
  const noGo = criteria.some((c) => c.group === 'noGo' && c.met === false);
  const goRules = criteria.filter((c) => c.group === 'go' && c.rule.enabled);
  // With every GO rule turned off nothing would be checked, so GO is not allowed.
  const go = goRules.length > 0 && goRules.every((c) => c.met);
  const notes = goRules.length ? [] : [NO_GO_RULE_ON];
  return { verdict: noGo ? 'NO-GO' : go ? 'GO' : 'CONDITIONAL GO', criteria, notes };
}

/** Reads stored rules; anything invalid or missing falls back to the defaults. */
export function parseRules(raw: unknown): { rules: RuleSet; error?: string } {
  if (raw === undefined || raw === null) return { rules: DEFAULT_RULES };
  const r = RuleSet.safeParse(raw);
  if (r.success) return { rules: r.data };
  const i = r.error.issues[0];
  return { rules: DEFAULT_RULES, error: `Saved rules are invalid (${i?.path.join('.')}: ${i?.message}); using the defaults.` };
}

/* ---------------- history ---------------- */

export const VerdictSnapshot = z.object({
  id: z.string().min(1),
  at: z.string(),
  releaseId: z.string().min(1),
  dataHash: z.string(),
  verdict: z.enum(['GO', 'CONDITIONAL GO', 'NO-GO']),
  /** Metrics at the time (shape of metrics.ts `Metrics`). */
  metrics: z.record(z.string(), z.union([z.number(), z.array(z.string())])),
  rules: RuleSet,
  /** Identifies the inputs; a new snapshot is stored only when it changes. */
  inputKey: z.string(),
});
export type VerdictSnapshot = Omit<z.infer<typeof VerdictSnapshot>, 'metrics'> & { metrics: Metrics };

/** Same data, rules and coverage threshold → same key (reopening the page adds no duplicate). */
export function inputKey(dataHash: string, rules: RuleSet, threshold: number, inferenceSkipped: boolean): string {
  return JSON.stringify([dataHash, rules, threshold, inferenceSkipped]);
}
