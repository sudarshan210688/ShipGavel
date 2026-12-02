// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateRelease } from '../src/lib/csv';
import { sampleFiles } from './helpers';

const REQ = 'req_id,module,title,description,priority\nREQ-1,Login,Sign in,,P1\n';
const TESTS = 'test_id,req_ids,module,title,type,status,last_run,flaky\nTC-1,REQ-1,Login,Signs in,auto,Pass,2026-11-28,N\n';
const DEF = 'bug_id,module,title,severity,status,req_ids,test_ids\nBUG-1,Login,Broken,Major,Open,REQ-1,TC-1\n';

describe('CSV validation', () => {
  it('accepts the Northwind Pay samples with no errors or warnings', () => {
    const r = validateRelease(sampleFiles());
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.rows.requirements).toHaveLength(20);
    expect(r.rows.tests).toHaveLength(40);
    expect(r.rows.defects).toHaveLength(10);
  });

  it('contains the deliberate sample cases', () => {
    const { rows } = validateRelease(sampleFiles());
    const linked = new Set(rows.tests.flatMap((t) => t.req_ids));
    // uncovered P1 requirement
    expect(rows.requirements.find((r) => r.req_id === 'REQ-104')?.priority).toBe('P1');
    expect(linked.has('REQ-104')).toBe(false);
    // open Critical defect linked to a requirement
    const bug = rows.defects.find((d) => d.bug_id === 'BUG-77')!;
    expect([bug.severity, bug.status, bug.req_ids]).toEqual(['Critical', 'Open', ['REQ-301']]);
    // failed and flaky tests
    expect(rows.tests.some((t) => t.status === 'Fail')).toBe(true);
    expect(rows.tests.filter((t) => t.flaky).length).toBeGreaterThan(1);
    // inferred-only coverage: REQ-403 has no linked test, TC-4004 has no req_ids
    expect(linked.has('REQ-403')).toBe(false);
    expect(rows.tests.find((t) => t.test_id === 'TC-4004')?.req_ids).toEqual([]);
  });

  it('reports a missing required column by name', () => {
    const r = validateRelease({ requirements: REQ, tests: TESTS.replace(',status', '').replace(',Pass', ''), defects: DEF });
    expect(r.errors).toContainEqual(expect.objectContaining({ file: 'tests', column: 'status', message: 'Missing required column "status"' }));
  });

  it('reports bad enum values with row and column', () => {
    const r = validateRelease({ requirements: REQ.replace(',P1', ',P9'), tests: TESTS, defects: DEF.replace('Major', 'Huge') });
    expect(r.errors).toContainEqual(expect.objectContaining({ file: 'requirements', row: 2, column: 'priority' }));
    expect(r.errors).toContainEqual(expect.objectContaining({ file: 'defects', row: 2, column: 'severity' }));
  });

  it('reports duplicate IDs', () => {
    const r = validateRelease({ requirements: REQ + 'REQ-1,Cart,Other,,P2\n', tests: TESTS, defects: DEF });
    expect(r.errors).toContainEqual(expect.objectContaining({ file: 'requirements', row: 3, message: expect.stringContaining('Duplicate req_id "REQ-1"') }));
  });

  it('warns (not errors) on unknown referenced IDs', () => {
    const r = validateRelease({ requirements: REQ, tests: TESTS.replace('TC-1,REQ-1', 'TC-1,REQ-404'), defects: DEF.replace(',TC-1', ',TC-9') });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toContainEqual(expect.objectContaining({ file: 'tests', column: 'req_ids', message: 'Unknown requirement "REQ-404"' }));
    expect(r.warnings).toContainEqual(expect.objectContaining({ file: 'defects', column: 'test_ids', message: 'Unknown test "TC-9"' }));
  });

  it('normalises enum spelling and case', () => {
    const r = validateRelease({ requirements: REQ.replace(',P1', ',p1'), tests: TESTS.replace(',auto,Pass,', ',AUTO,not run,'), defects: DEF.replace('Open', 'open') });
    expect(r.errors).toEqual([]);
    expect(r.rows.tests[0]).toMatchObject({ type: 'auto', status: 'Not Run', flaky: false });
    expect(r.rows.requirements[0].priority).toBe('P1');
    expect(r.rows.defects[0].status).toBe('Open');
  });

  it('rejects bad flaky and date values', () => {
    const r = validateRelease({ requirements: REQ, tests: TESTS.replace('2026-11-28,N', '28/11/2026,maybe'), defects: DEF });
    expect(r.errors).toContainEqual(expect.objectContaining({ column: 'flaky' }));
    expect(r.errors).toContainEqual(expect.objectContaining({ column: 'last_run' }));
  });

  it('handles a BOM, extra spaces in headers and blank lines', () => {
    const r = validateRelease({ requirements: '﻿' + REQ.replace('req_id,module', ' req_id , module') + '\n\n', tests: TESTS, defects: DEF });
    expect(r.errors).toEqual([]);
    expect(r.rows.requirements).toHaveLength(1);
  });
});
