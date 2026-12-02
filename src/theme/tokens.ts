/**
 * Courtroom theme tokens — the single source of truth for ShipGavel colours and fonts.
 * src/index.css mirrors these values in its Tailwind `@theme` block
 * (tests/smoke.test.tsx checks that both stay in sync).
 */
export const colors = {
  navy: '#1F2A44',
  'navy-deep': '#141C30',
  brass: '#B08D57',
  'brass-light': '#D9C29A',
  parchment: '#FAF7F0',
  line: '#E7DFCF',
  muted: '#4B5563',
  ink: '#1E1E1E',
  'verdict-go': '#2E7D4F',
  'verdict-conditional': '#8A5A12',
  'verdict-nogo': '#B3261E',
} as const;

export const fonts = {
  display: "'Source Serif 4', Georgia, 'Times New Roman', serif",
  body: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
} as const;

export type ColorToken = keyof typeof colors;
