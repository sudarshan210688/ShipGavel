import { forwardRef, useId, type ButtonHTMLAttributes, type MouseEvent } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';
import { Tooltip } from './tooltip';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-navy text-white hover:bg-navy-deep',
        secondary: 'border border-slate-300 bg-white text-navy hover:bg-parchment',
        quiet: 'text-navy hover:bg-navy/5',
        destructive: 'bg-verdict-nogo text-white hover:bg-[#8F1F18]',
      },
      size: {
        sm: 'h-8 px-3 text-[13px]',
        md: 'h-10 px-4 text-sm',
        icon: 'h-8 w-8',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Shown as a tooltip when the button is disabled; the button stays focusable so keyboard users can read it. */
  disabledReason?: string;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, disabledReason, disabled, onClick, type, ...props }, ref) => {
    const reasonId = useId();
    const Comp = asChild ? Slot : 'button';
    const cls = cn(buttonVariants({ variant, size }), className);
    if (disabled && disabledReason && !asChild) {
      const block = (e: MouseEvent<HTMLButtonElement>) => e.preventDefault();
      return (
        <>
          <Tooltip content={disabledReason}>
            <button ref={ref} type={type ?? 'button'} className={cls} aria-disabled="true" aria-describedby={reasonId} onClick={block} {...props} />
          </Tooltip>
          <span id={reasonId} className="sr-only">
            {disabledReason}
          </span>
        </>
      );
    }
    return <Comp ref={ref} type={asChild ? undefined : (type ?? 'button')} className={cls} disabled={disabled} onClick={onClick} {...props} />;
  },
);
Button.displayName = 'Button';
