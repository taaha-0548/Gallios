// apps/gallio-web/components/DataTable.tsx — brief §5.2. Generic table shell
// on @tanstack/react-table: sticky header, 44px rows, hairline dividers,
// sortable columns (sort icon on hover/active only), pagination (25/page,
// "Showing 1-25 of N"), row hover + a visible "Open" affordance, keyboard
// navigation (↑/↓ moves focus, Enter opens), loading skeleton rows, and an
// empty state slot. Filtering/search/saved-views are page-specific and live
// in the caller's own toolbar above this component — this component only
// owns sort/paginate/select/render.
'use client';

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  isLoading?: boolean;
  getRowId: (row: TData) => string;
  onRowClick?: (row: TData) => void;
  emptyState?: ReactNode;
  pageSize?: number;
  initialSorting?: SortingState;
  enableRowSelection?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (next: RowSelectionState) => void;
}

export function DataTable<TData>({
  columns,
  data,
  isLoading = false,
  getRowId,
  onRowClick,
  emptyState,
  pageSize = 25,
  initialSorting = [],
  enableRowSelection = false,
  rowSelection,
  onRowSelectionChange,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [pageIndex, setPageIndex] = useState(0);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      ...(enableRowSelection ? { rowSelection: rowSelection ?? {} } : {}),
    },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId,
    enableRowSelection,
    onRowSelectionChange: (updater) => {
      if (!onRowSelectionChange) return;
      const current = rowSelection ?? {};
      const next = typeof updater === 'function' ? updater(current) : updater;
      onRowSelectionChange(next);
    },
  });

  const rows = table.getRowModel().rows;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const clampedPageIndex = Math.min(pageIndex, pageCount - 1);
  const pageRows = rows.slice(clampedPageIndex * pageSize, clampedPageIndex * pageSize + pageSize);

  function handleRowKeyDown(e: KeyboardEvent<HTMLTableRowElement>, row: TData) {
    if (e.key === 'Enter') {
      onRowClick?.(row);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const focusable = bodyRef.current?.querySelectorAll<HTMLTableRowElement>('tr[data-clickable-row]');
    if (!focusable || focusable.length === 0) return;
    const currentIndex = Array.from(focusable).indexOf(e.currentTarget);
    const nextIndex = e.key === 'ArrowDown' ? currentIndex + 1 : currentIndex - 1;
    focusable[Math.max(0, Math.min(focusable.length - 1, nextIndex))]?.focus();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-body">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="border-b border-border bg-surface-muted">
                  {headerGroup.headers.map((header) => {
                    const sortable = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    return (
                      <th
                        key={header.id}
                        className="group h-11 px-3 text-left text-caption font-medium text-text-secondary"
                      >
                        {header.isPlaceholder ? null : (
                          <button
                            type="button"
                            onClick={sortable ? header.column.getToggleSortingHandler() : undefined}
                            className={cn(
                              'inline-flex items-center gap-1',
                              sortable ? 'cursor-pointer hover:text-text' : 'cursor-default',
                            )}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {sortable && (
                              <span className={cn('transition-opacity', sorted ? 'opacity-100' : 'opacity-0 group-hover:opacity-60')}>
                                {sorted === 'desc' ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                              </span>
                            )}
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody ref={bodyRef}>
              {isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} className="border-b border-border last:border-b-0">
                    {columns.map((_, j) => (
                      <td key={j} className="px-3 py-3">
                        <div className="h-4 w-full max-w-[160px] animate-pulse rounded bg-surface-muted" />
                      </td>
                    ))}
                  </tr>
                ))}

              {!isLoading && pageRows.length === 0 && (
                <tr>
                  <td colSpan={columns.length} className="px-3 py-12">
                    {emptyState}
                  </td>
                </tr>
              )}

              {!isLoading &&
                pageRows.map((row) => (
                  <tr
                    key={row.id}
                    data-clickable-row={onRowClick ? '' : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={() => onRowClick?.(row.original)}
                    onKeyDown={onRowClick ? (e) => handleRowKeyDown(e, row.original) : undefined}
                    className={cn(
                      'group/row border-b border-border last:border-b-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                      onRowClick && 'cursor-pointer hover:bg-surface-muted',
                    )}
                  >
                    {row.getVisibleCells().map((cell, i) => (
                      <td key={cell.id} className="h-11 px-3 align-middle">
                        <div className="flex items-center justify-between gap-2">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          {onRowClick && i === row.getVisibleCells().length - 1 && (
                            <ArrowRight
                              size={14}
                              strokeWidth={1.75}
                              className="shrink-0 text-text-tertiary opacity-0 transition-opacity group-hover/row:opacity-100"
                            />
                          )}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {!isLoading && rows.length > 0 && (
        <div className="flex items-center justify-between text-caption text-text-tertiary">
          <span>
            Showing {clampedPageIndex * pageSize + 1}–{Math.min((clampedPageIndex + 1) * pageSize, rows.length)} of {rows.length}
          </span>
          {pageCount > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={clampedPageIndex === 0}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                className="rounded-md border border-border px-2.5 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={clampedPageIndex >= pageCount - 1}
                onClick={() => setPageIndex((p) => Math.min(pageCount - 1, p + 1))}
                className="rounded-md border border-border px-2.5 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
