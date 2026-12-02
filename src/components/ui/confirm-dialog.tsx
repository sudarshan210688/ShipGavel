import type { ReactNode } from 'react';
import * as AD from '@radix-ui/react-alert-dialog';
import { buttonVariants } from './button';
import { cn } from '../../lib/cn';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

/** Modal confirm (Radix AlertDialog): focus stays inside, Escape cancels, focus returns to the trigger. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, cancelLabel = 'Cancel', destructive, onConfirm }: ConfirmDialogProps) {
  return (
    <AD.Root open={open} onOpenChange={onOpenChange}>
      <AD.Portal>
        <AD.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <AD.Content className="fixed left-1/2 top-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
          <AD.Title className="text-base font-semibold text-ink">{title}</AD.Title>
          <AD.Description className="text-sm text-muted">{description}</AD.Description>
          <div className="flex justify-end gap-2 pt-1">
            <AD.Cancel className={buttonVariants({ variant: 'secondary', size: 'sm' })}>{cancelLabel}</AD.Cancel>
            <AD.Action className={cn(buttonVariants({ variant: destructive ? 'destructive' : 'primary', size: 'sm' }))} onClick={onConfirm}>
              {confirmLabel}
            </AD.Action>
          </div>
        </AD.Content>
      </AD.Portal>
    </AD.Root>
  );
}
