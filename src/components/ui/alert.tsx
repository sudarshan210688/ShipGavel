import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '../../lib/cn';

const STYLES = {
  info: { box: 'border-indigo-200 bg-indigo-50 text-indigo-950', Icon: Info, icon: 'text-indigo-700' },
  success: { box: 'border-green-200 bg-green-50 text-green-950', Icon: CheckCircle2, icon: 'text-green-700' },
  warning: { box: 'border-amber-300 bg-amber-50 text-amber-950', Icon: AlertTriangle, icon: 'text-amber-700' },
  error: { box: 'border-red-200 bg-red-50 text-red-950', Icon: XCircle, icon: 'text-red-700' },
} as const;

/** Inline message with icon + text. role defaults to status (polite). */
export function Alert({ tone = 'info', children, className, role = 'status', title }: { tone?: keyof typeof STYLES; children: ReactNode; className?: string; role?: 'status' | 'alert' | 'note'; title?: ReactNode }) {
  const s = STYLES[tone];
  return (
    <div role={role === 'note' ? undefined : role} className={cn('flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm', s.box, className)}>
      <s.Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', s.icon)} />
      <div className="min-w-0 space-y-1">
        {title && <div className="font-semibold">{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
}
