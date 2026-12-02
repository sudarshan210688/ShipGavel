/**
 * Shared Tailwind class strings (P10 look). New code uses the components in src/components/ui;
 * these strings match them for elements that are not components (links styled as buttons etc.).
 */
import { buttonVariants } from '../components/ui/button';

export const btn = buttonVariants({ variant: 'primary', size: 'md' });
export const btnLight = buttonVariants({ variant: 'secondary', size: 'md' });
export const btnSmall = buttonVariants({ variant: 'secondary', size: 'sm' });
export const card = 'rounded-xl border border-line bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4';
export const notice = 'rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950';
export const input = 'h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm';
export const select = 'h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px]';
