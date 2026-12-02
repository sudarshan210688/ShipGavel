/** The seven ShipGavel pages, in navigation order. */
export interface PageInfo {
  path: string;
  name: string;
  summary: string;
  arrivesIn: string;
}

export const PAGES: readonly PageInfo[] = [
  { path: '/loader', name: 'Loader', summary: 'Load the in-browser models and check WebGPU.', arrivesIn: 'P1' },
  { path: '/filing', name: 'Filing', summary: 'Import a release from requirements, tests and defects CSVs.', arrivesIn: 'P2' },
  { path: '/hearing', name: 'Hearing', summary: 'Ask questions about the release and get evidence-tagged answers.', arrivesIn: 'P5' },
  { path: '/docket', name: 'Docket', summary: 'Requirements that are uncovered or at risk.', arrivesIn: 'P3' },
  { path: '/verdict', name: 'Verdict', summary: 'Deterministic GO / CONDITIONAL GO / NO-GO with criteria.', arrivesIn: 'P4' },
  { path: '/case-file', name: 'Case File', summary: 'Decisions, flaky modules and notes remembered for this release.', arrivesIn: 'P6' },
  { path: '/settings', name: 'Settings', summary: 'Thresholds, rules, model sources and offline mode.', arrivesIn: 'P9' },
];
