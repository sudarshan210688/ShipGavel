import type { HTMLAttributes, ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, Check, CircleMinus, Info, X } from 'lucide-react';
import { cn } from '../../lib/cn';

export const badgeVariants = cva('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-body font-semibold [&_svg]:shrink-0', {
  variants: {
    tone: {
      go: 'bg-verdict-go text-white',
      conditional: 'bg-[#B45309] text-white',
      nogo: 'bg-verdict-nogo text-white',
      success: 'bg-green-100 text-green-800',
      warning: 'bg-amber-100 text-amber-900',
      danger: 'bg-red-100 text-red-800',
      info: 'bg-indigo-100 text-indigo-800',
      neutral: 'bg-slate-100 text-slate-700',
      navy: 'bg-navy text-white',
      outline: 'border border-line bg-white text-ink',
    },
    size: { sm: 'px-2 py-0.5 text-xs [&_svg]:size-3', md: 'px-2.5 py-1 text-[13px] [&_svg]:size-3.5', lg: 'px-4 py-2 text-xl [&_svg]:size-5' },
  },
  defaultVariants: { tone: 'neutral', size: 'sm' },
});

const ICONS = { check: Check, x: X, warn: AlertTriangle, minus: CircleMinus, info: Info } as const;

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  icon?: keyof typeof ICONS;
  children: ReactNode;
}

/** Status label: always text, optionally an icon — never colour alone. */
export function Badge({ tone, size, icon, className, children, ...props }: BadgeProps) {
  const Icon = icon ? ICONS[icon] : undefined;
  return (
    <span className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {Icon && <Icon aria-hidden="true" strokeWidth={2.5} />}
      {children}
    </span>
  );
}

export type VerdictValue = 'GO' | 'CONDITIONAL GO' | 'NO-GO';
export const VERDICT_BADGE: Record<VerdictValue, { tone: 'go' | 'conditional' | 'nogo'; icon: 'check' | 'warn' | 'minus' }> = {
  GO: { tone: 'go', icon: 'check' },
  'CONDITIONAL GO': { tone: 'conditional', icon: 'warn' },
  'NO-GO': { tone: 'nogo', icon: 'minus' },
};
