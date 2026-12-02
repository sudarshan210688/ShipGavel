import { useState, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { cn } from '../../lib/cn';

export type { ColumnDef } from '@tanstack/react-table';

export interface DataTableProps<T> {
  /** Accessible name of the table. */
  label: string;
  columns: ColumnDef<T, any>[];
  data: T[];
  /** Placeholder of the filter box; no box when omitted. */
  filterPlaceholder?: string;
  empty?: ReactNode;
  initialSorting?: SortingState;
  getRowId?: (row: T, index: number) => string;
  /** Extra controls next to the filter box (e.g. a status select). */
  toolbar?: ReactNode;
  rowClassName?: (row: T) => string | undefined;
}

/** Table with sortable headers (click or Enter), a filter box and an empty state. */
export function DataTable<T>({ label, columns, data, filterPlaceholder, empty, initialSorting = [], getRowId, toolbar, rowClassName }: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [filter, setFilter] = useState('');
  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter: filter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setFilter,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: 'includesString',
  });
  const rows = table.getRowModel().rows;
  return (
    <div className="space-y-3">
      {(filterPlaceholder || toolbar) && (
        <div className="flex flex-wrap items-center gap-2">
          {filterPlaceholder && (
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                aria-label={`Filter ${label}`}
                placeholder={filterPlaceholder}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="h-9 w-64 rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-[13px]"
              />
            </div>
          )}
          {toolbar}
          {filter && (
            <span className="text-xs text-muted" role="status">
              {rows.length} of {data.length} shown
            </span>
          )}
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table aria-label={label} className="w-full border-collapse text-[13px]">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="bg-[#F8F5EE] text-left text-slate-700">
                {hg.headers.map((h) => {
                  const sorted = h.column.getIsSorted();
                  const canSort = h.column.getCanSort();
                  return (
                    <th
                      key={h.id}
                      scope="col"
                      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : canSort ? 'none' : undefined}
                      className="px-3 py-2.5 font-semibold whitespace-nowrap"
                    >
                      {h.isPlaceholder ? null : canSort ? (
                        <button type="button" onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 rounded hover:text-navy">
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sorted === 'asc' ? <ArrowUp aria-hidden="true" className="size-3.5" /> : sorted === 'desc' ? <ArrowDown aria-hidden="true" className="size-3.5" /> : <ArrowUpDown aria-hidden="true" className="size-3.5 opacity-50" />}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-6 text-center text-muted">
                  {filter ? 'No rows match the filter.' : (empty ?? 'Nothing here yet.')}
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className={cn('border-t border-slate-200 align-top', rowClassName?.(r.original))}>
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id} className="px-3 py-2.5">
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
