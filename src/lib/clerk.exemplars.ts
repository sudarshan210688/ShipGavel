/**
 * Clerk exemplars (Architecture §6.3.3): 6–8 example questions per bench, embedded once
 * per session with the query prefix. Keywords and ID types give a +0.05 boost.
 */
export const BENCHES = ['Coverage', 'Defects', 'Risk', 'Automation', 'General'] as const;
export type Bench = (typeof BENCHES)[number];

export const EXEMPLARS: Record<Bench, string[]> = {
  Coverage: [
    'Which requirements have no tests?',
    'Which P1 requirements are not covered?',
    'Is every requirement linked to a test?',
    'Show the coverage gaps in this release.',
    'What is the test coverage for the Login module?',
    'Which requirements are only covered by failing tests?',
    'Is REQ-104 covered by any test?',
  ],
  Defects: [
    'Is BUG-77 fixed?',
    'Which defects are still open?',
    'List the critical bugs.',
    'Which open defects affect P1 requirements?',
    'What is the status of the refund bug?',
    'How many blocker defects do we have?',
    'Which bugs were found by failing tests?',
  ],
  Risk: [
    'Can we release Payments?',
    'Are we ready to ship?',
    'What are the biggest risks for this release?',
    'What would block the release?',
    'Is it safe to go live with Refunds?',
    'What must be fixed before release?',
    'Which modules are risky to release?',
  ],
  Automation: [
    'Which tests are flaky?',
    'How many tests are automated?',
    'Which automated tests are failing?',
    'Which tests were not run?',
    'Which tests are blocked?',
    'Show the manual tests for Notifications.',
    'When was TC-2004 last run?',
  ],
  General: [
    'Hi',
    'Hello, what can you do?',
    'Summarise this release.',
    'What is this release about?',
    'Thanks',
    'Give me an overview of the release data.',
  ],
};

/** A keyword match or a mentioned ID of this type adds the boost to the bench once. */
export const BENCH_KEYWORDS: Record<Bench, RegExp | undefined> = {
  Coverage: /\b(cover(ed|age)?|uncovered|untested|no tests?|traceab\w*|requirements?|gaps?)\b/i,
  Defects: /\b(bugs?|defects?|fixed|severity|critical|blockers?|issues?)\b/i,
  Risk: /\b(release|ship|ready|readiness|risks?|risky|launch|go[- ]live|safe)\b/i,
  Automation: /\b(flaky|automat\w*|manual|regression|pipeline|not run|blocked tests?|last run)\b/i,
  General: undefined,
};

export const BENCH_ID_PREFIX: Partial<Record<Bench, string>> = {
  Coverage: 'REQ-',
  Defects: 'BUG-',
  Automation: 'TC-',
};

export const CLERK_BOOST = 0.05;
