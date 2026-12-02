import { Toaster as Sonner, toast } from 'sonner';

/** Short pop-up messages (bottom right). Errors that need action stay inline as <Alert>. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: 'rounded-xl border border-slate-200 bg-white text-ink shadow-lg font-body',
          description: 'text-muted',
        },
      }}
    />
  );
}

export { toast };
