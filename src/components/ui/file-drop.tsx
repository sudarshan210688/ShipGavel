import { useId, useState, type ReactNode } from 'react';
import { useDropzone, type Accept } from 'react-dropzone';
import { CheckCircle2, FileText, Upload, XCircle } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Button } from './button';

export interface PickedFile {
  name: string;
  size?: number;
  /** Extra detail after the size, e.g. "20 rows". */
  detail?: string;
}

export interface FileDropProps {
  /** id of the hidden file input (kept stable for tests and labels). */
  id: string;
  label: string;
  /** Small text after the label, e.g. the expected file name. */
  sublabel?: string;
  accept: Accept;
  /** What to drop, e.g. "requirements.csv". */
  expect: string;
  hint?: string;
  file?: PickedFile;
  status?: { tone: 'ok' | 'error' | 'info'; text: string };
  onFile: (file: File) => void;
  onRemove?: () => void;
  disabled?: boolean;
  extra?: ReactNode;
  compact?: boolean;
}

export function formatBytes(n?: number): string {
  if (n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * Visible file picker: drop zone + "Choose file" button. The real <input type=file> is hidden
 * but keeps `id` (labels and tests use it); Enter/Space on the button opens the picker.
 */
export function FileDrop({ id, label, sublabel, accept, expect, hint, file, status, onFile, onRemove, disabled, extra, compact }: FileDropProps) {
  const hintId = useId();
  // own drag state: cleared on drop and on leave (the library's flag can stay set after a drop)
  const [isDragActive, setOver] = useState(false);
  const { getRootProps, getInputProps, open } = useDropzone({
    accept,
    multiple: false,
    noClick: true,
    noKeyboard: true,
    disabled,
    useFsAccessApi: false,
    onDragEnter: () => setOver(true),
    onDragLeave: () => setOver(false),
    onDrop: (accepted, rejected) => {
      setOver(false);
      const f = accepted[0] ?? rejected[0]?.file;
      if (f) onFile(f);
    },
  });
  const tone = status?.tone ?? (file ? 'ok' : undefined);
  const box = file
    ? tone === 'error'
      ? 'border border-red-300 bg-red-50'
      : 'border border-green-300 bg-green-50'
    : cn('border-2 border-dashed', isDragActive ? 'border-navy bg-navy/5' : 'border-brass bg-[#FFFDF8]');
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="font-semibold text-ink">
          {label}
        </label>
        {sublabel && <span className="text-xs text-muted">{sublabel}</span>}
      </div>
      <div {...getRootProps({ className: cn('rounded-xl p-3.5 transition-colors', box, disabled && 'opacity-60') })} data-testid={`${id}-drop`}>
        <input {...getInputProps({ id, 'aria-describedby': hintId })} />
        {file ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileText aria-hidden="true" className={cn('size-7 shrink-0', tone === 'error' ? 'text-red-700' : 'text-green-800')} strokeWidth={1.6} />
              <div className="min-w-0">
                <div className="break-all font-semibold">{file.name}</div>
                <div className="text-xs text-muted">{[formatBytes(file.size), file.detail].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            {status && (
              <div className={cn('flex items-center gap-1.5 text-[13px] font-medium', status.tone === 'error' ? 'text-red-800' : status.tone === 'ok' ? 'text-green-800' : 'text-muted')}>
                {status.tone === 'error' ? <XCircle aria-hidden="true" className="size-4" /> : status.tone === 'ok' ? <CheckCircle2 aria-hidden="true" className="size-4" /> : null}
                {status.text}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={open} disabled={disabled} aria-label={`Replace ${label} file`}>
                Replace
              </Button>
              {onRemove && (
                <Button size="sm" variant="quiet" onClick={onRemove} disabled={disabled} aria-label={`Remove ${label} file`}>
                  Remove
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className={cn('flex items-center gap-2.5', compact ? 'flex-wrap' : 'flex-col py-2 text-center')}>
            <Upload aria-hidden="true" className="size-7 shrink-0 text-navy" strokeWidth={1.6} />
            <div className={cn('min-w-0', compact && 'flex-1')}>
              <div className="font-semibold">{isDragActive ? `Drop ${expect}` : `Drop ${expect} here`}</div>
              {!compact && <div className="text-xs text-muted">or</div>}
            </div>
            <Button size="sm" onClick={open} disabled={disabled} aria-label={`Choose ${label} file`}>
              Choose file
            </Button>
          </div>
        )}
        <p id={hintId} className={cn('mt-2 text-xs text-muted', !hint && 'sr-only')}>
          {hint ?? `Expected: ${expect}`}
        </p>
      </div>
      {extra}
    </div>
  );
}
