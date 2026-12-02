import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EvidenceAnswer } from '../src/components/EvidenceAnswer';
import { SourceChip } from '../src/components/SourceChip';
import type { SentenceCheck } from '../src/lib/evidence';

const sentences: SentenceCheck[] = [
  { text: 'BUG-77 is Open (BUG-77).', tag: 'supported', score: 0.86, best: 'BUG-77' },
  { text: 'TC-2004 is flaky.', tag: 'weak', score: 0.64, best: 'TC-2004' },
  { text: 'The pass rate is 98%.', tag: 'unsupported', rule: 'number', detail: '98 is not in the release data' },
  { text: 'No evidence on record.', tag: 'neutral' },
];

describe('EvidenceAnswer', () => {
  it('shows a tag (icon + text) per sentence and strikes ❌ sentences', () => {
    render(<EvidenceAnswer sentences={sentences} quality="ok" retries={0} />, { wrapper: MemoryRouter });
    const items = within(screen.getByLabelText('Answer with evidence tags')).getAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('data-tag'))).toEqual(['supported', 'weak', 'unsupported', 'neutral']);
    // P10: the icon is an SVG (lucide) next to the text, not an emoji
    expect(items[0]).toHaveTextContent('Supported');
    expect(items[1]).toHaveTextContent('Weak support');
    expect(items[2]).toHaveTextContent('No evidence on record');
    for (const li of items.slice(0, 3)) expect(li.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(items[2]).toHaveTextContent('98 is not in the release data');
    expect(within(items[2]).getByText('The pass rate is 98%.')).toHaveClass('line-through');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Refined once/)).toBeNull();
  });

  it('shows "Refined once" and the low-quality banner', () => {
    render(<EvidenceAnswer sentences={sentences} quality="low" retries={1} />, { wrapper: MemoryRouter });
    expect(screen.getByText('↻ Refined once')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('not saved to the Record');
  });

  it('shows the metrics strip with a Verdict link', () => {
    const m = { pass_rate: 86.49, execution_rate: 92.5, open_blockers: 0, open_criticals: 1, uncovered_pct: 5 } as never;
    render(<EvidenceAnswer sentences={sentences} metrics={m} />, { wrapper: MemoryRouter });
    const strip = screen.getByLabelText('Metrics strip');
    expect(strip).toHaveTextContent('Pass rate 86.5%');
    expect(strip).toHaveTextContent('Open Blocker / Critical 0 / 1');
    expect(within(strip).getByRole('link', { name: 'Verdict →' })).toHaveAttribute('href', '/verdict');
  });
});

describe('SourceChip', () => {
  it('shows the row on hover or keyboard focus', () => {
    render(<SourceChip id="BUG-77" text="BUG-77 [Refunds] (Critical, Open) Refund to UPI fails with error 502." pinned cited />);
    const chip = screen.getByRole('button', { name: /BUG-77: BUG-77 \[Refunds\]/ });
    expect(chip).toHaveTextContent('BUG-77 ⚑');
    expect(chip).toHaveAttribute('tabindex', '0');
    const tip = screen.getByRole('tooltip', { hidden: true });
    expect(tip).toHaveTextContent('Refund to UPI fails with error 502.');
    expect(tip).toHaveClass('group-hover:block', 'group-focus-within:block');
    fireEvent.focus(chip);
  });
});
