// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, NO_GO_RULE_ON, RuleSet, evaluate, inputKey, parseRules, ruleText, type Rule } from '../src/lib/rules';
import type { Metrics } from '../src/lib/metrics';

function metrics(over: Partial<Metrics>): Metrics {
  return {
    totalTests: 100,
    executed: 100,
    passed: 96,
    failed: 4,
    blocked: 0,
    notRun: 0,
    pass_rate: 96,
    execution_rate: 100,
    open_blockers: 0,
    open_criticals: 0,
    openDefects: 0,
    totalRequirements: 25,
    uncovered: 1,
    uncovered_pct: 4,
    failedIds: [],
    blockedIds: [],
    notRunIds: [],
    openBlockerIds: [],
    openCriticalIds: [],
    openMajorIds: [],
    openMinorIds: [],
    uncoveredIds: [],
    notes: [],
    ...over,
  };
}

const withRule = (id: string, patch: Partial<Rule>) =>
  RuleSet.parse({
    noGo: DEFAULT_RULES.noGo.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    go: DEFAULT_RULES.go.map((r) => (r.id === id ? { ...r, ...patch } : r)),
  });

describe('verdict rules', () => {
  it('GO when pass rate ≥ 95%, uncovered ≤ 5% and no NO-GO condition', () => {
    const e = evaluate(metrics({}), DEFAULT_RULES);
    expect(e.verdict).toBe('GO');
    expect(e.criteria.every((c) => c.met)).toBe(true);
  });

  it('NO-GO on an open Critical, naming the failing criterion', () => {
    const e = evaluate(metrics({ open_criticals: 1 }), DEFAULT_RULES);
    expect(e.verdict).toBe('NO-GO');
    expect(e.criteria.filter((c) => c.met === false).map((c) => c.text)).toEqual(['Open Critical defects > 0']);
  });

  it('NO-GO on an open Blocker or a pass rate below 85%', () => {
    expect(evaluate(metrics({ open_blockers: 2 }), DEFAULT_RULES).verdict).toBe('NO-GO');
    expect(evaluate(metrics({ pass_rate: 84.9 }), DEFAULT_RULES).verdict).toBe('NO-GO');
    expect(evaluate(metrics({ pass_rate: 85 }), DEFAULT_RULES).verdict).toBe('CONDITIONAL GO');
  });

  it('CONDITIONAL GO between the thresholds', () => {
    expect(evaluate(metrics({ pass_rate: 90 }), DEFAULT_RULES).verdict).toBe('CONDITIONAL GO');
    expect(evaluate(metrics({ uncovered_pct: 5.01 }), DEFAULT_RULES).verdict).toBe('CONDITIONAL GO');
    expect(evaluate(metrics({ pass_rate: 95, uncovered_pct: 5 }), DEFAULT_RULES).verdict).toBe('GO');
  });

  it('the sample release (86.5% pass, 1 open Critical, 5% uncovered) is NO-GO', () => {
    const e = evaluate(metrics({ pass_rate: (32 / 37) * 100, open_criticals: 1, uncovered_pct: 5 }), DEFAULT_RULES);
    expect(e.verdict).toBe('NO-GO');
    expect(e.criteria.find((c) => c.rule.id === 'nogo-criticals')!.met).toBe(false);
    expect(e.criteria.find((c) => c.rule.id === 'go-pass-rate')!.met).toBe(false);
  });

  it('ignores disabled rules: Critical rule off + 96% / 4% → GO', () => {
    const rules = withRule('nogo-criticals', { enabled: false });
    const e = evaluate(metrics({ open_criticals: 1 }), rules);
    expect(e.verdict).toBe('GO');
    expect(e.criteria.find((c) => c.rule.id === 'nogo-criticals')!.met).toBeUndefined();
  });

  it('never gives GO when every GO rule is off', () => {
    const allOff = RuleSet.parse({
      noGo: DEFAULT_RULES.noGo.map((r) => ({ ...r, enabled: false })),
      go: DEFAULT_RULES.go.map((r) => ({ ...r, enabled: false })),
    });
    const e = evaluate(metrics({ open_criticals: 1 }), allOff);
    expect(e.verdict).toBe('CONDITIONAL GO');
    expect(e.notes).toEqual([NO_GO_RULE_ON]);
    // NO-GO rules still apply when GO rules are off
    const goOff = RuleSet.parse({ ...DEFAULT_RULES, go: DEFAULT_RULES.go.map((r) => ({ ...r, enabled: false })) });
    expect(evaluate(metrics({ open_criticals: 1 }), goOff).verdict).toBe('NO-GO');
    expect(evaluate(metrics({}), goOff).verdict).toBe('CONDITIONAL GO');
    // one GO rule on is enough
    expect(evaluate(metrics({}), withRule('go-uncovered', { enabled: false })).verdict).toBe('GO');
    expect(evaluate(metrics({}), DEFAULT_RULES).notes).toEqual([]);
  });

  it('applies edited thresholds and operators', () => {
    expect(evaluate(metrics({ pass_rate: 96 }), withRule('go-pass-rate', { value: 98 })).verdict).toBe('CONDITIONAL GO');
    expect(evaluate(metrics({ open_criticals: 1 }), withRule('nogo-criticals', { op: '>', value: 1 })).verdict).toBe('GO');
  });

  it('describes rules in plain text', () => {
    expect(DEFAULT_RULES.noGo.map(ruleText)).toEqual(['Open Blocker defects > 0', 'Open Critical defects > 0', 'Pass rate < 85%']);
    expect(DEFAULT_RULES.go.map(ruleText)).toEqual(['Pass rate >= 95%', 'Uncovered requirements <= 5%']);
  });

  it('validates stored rules and falls back to the defaults', () => {
    expect(parseRules(undefined).rules).toEqual(DEFAULT_RULES);
    const bad = parseRules({ noGo: [{ id: 'x', metric: 'speed', op: '>', value: 1, enabled: true }], go: [] });
    expect(bad.rules).toEqual(DEFAULT_RULES);
    expect(bad.error).toMatch(/Saved rules are invalid/);
    const negative = { ...DEFAULT_RULES, go: [{ ...DEFAULT_RULES.go[0], value: -1 }] };
    expect(RuleSet.safeParse(negative).success).toBe(false);
  });

  it('keys history entries by data, rules and threshold', () => {
    const a = inputKey('h1', DEFAULT_RULES, 0.75, false);
    expect(inputKey('h1', DEFAULT_RULES, 0.75, false)).toBe(a);
    expect(inputKey('h2', DEFAULT_RULES, 0.75, false)).not.toBe(a);
    expect(inputKey('h1', withRule('go-pass-rate', { value: 98 }), 0.75, false)).not.toBe(a);
    expect(inputKey('h1', DEFAULT_RULES, 0.8, false)).not.toBe(a);
  });
});
