/** A row ID chip; hovering or focusing it shows the row (Architecture §6.3.7). */
export function SourceChip({ id, text, mentioned, pinned, cited }: { id: string; text?: string; mentioned?: boolean; pinned?: boolean; cited?: boolean }) {
  return (
    <span className="group relative mr-1 inline-block">
      <span
        tabIndex={0}
        role="button"
        aria-label={text ? `${id}: ${text}` : id}
        data-source={id}
        className={`inline-block cursor-default rounded-md border px-1.5 py-0.5 font-mono focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${cited ? 'border-navy bg-navy text-white' : 'border-line bg-white text-slate-700'}`}
      >
        {id}
        {mentioned ? ' ★' : ''}
        {pinned ? ' ⚑' : ''}
      </span>
      {text && (
        <span role="tooltip" className="pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 hidden w-80 rounded-lg bg-ink p-2.5 font-sans text-xs text-white shadow-lg group-hover:block group-focus-within:block">
          {text}
        </span>
      )}
    </span>
  );
}
