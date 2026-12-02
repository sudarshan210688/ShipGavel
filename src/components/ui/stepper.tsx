import { Check } from 'lucide-react';
import { Fragment } from 'react';
import { cn } from '../../lib/cn';

export type StepState = 'done' | 'current' | 'todo';

/** Horizontal step indicator (state also in text for screen readers). */
export function Stepper({ steps, label }: { steps: { label: string; state: StepState }[]; label: string }) {
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-2 text-[13px]">
      {steps.map((s, i) => (
        <Fragment key={s.label}>
          {i > 0 && <li aria-hidden="true" className={cn('h-0.5 w-8', s.state === 'todo' ? 'bg-slate-200' : 'bg-brass')} />}
          <li aria-current={s.state === 'current' ? 'step' : undefined} className={cn('flex items-center gap-1.5 font-semibold', s.state === 'done' ? 'text-green-800' : s.state === 'current' ? 'text-navy' : 'text-muted font-medium')}>
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex size-6 items-center justify-center rounded-full text-xs',
                s.state === 'done' ? 'bg-green-100' : s.state === 'current' ? 'bg-navy text-white' : 'border border-slate-300',
              )}
            >
              {s.state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            {s.label}
            <span className="sr-only">{s.state === 'done' ? ' (done)' : s.state === 'current' ? ' (current step)' : ''}</span>
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
