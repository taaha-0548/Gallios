// apps/gallio-web/components/QueueTable.tsx — the Queue's column definitions
// (brief §7.3) on top of the generic DataTable. Kept separate from
// app/applications/page.tsx so the columns (a fair amount of per-cell
// markup) don't crowd out that page's filter/saved-view logic.
'use client';

import type { ReactNode } from 'react';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import { Check } from 'lucide-react';
import { DataTable } from './DataTable';
import { DecisionBadge } from './DecisionBadge';
import { getSegmentLabel } from '@/lib/labels';
import type { CaseSummary } from '@/lib/types/case';
import { cn } from '@/lib/utils';

function AssignedCell({ caseId, assignedTo, onAssignToMe }: { caseId: string; assignedTo: string | null; onAssignToMe: (id: string) => void }) {
  if (assignedTo) return <span className="text-body text-text">{assignedTo}</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onAssignToMe(caseId);
      }}
      className="group/assign flex items-center gap-1 text-body text-text-tertiary hover:text-accent-text"
    >
      <span className="group-hover/assign:hidden [@media(hover:none)]:hidden">Unassigned</span>
      <span className="hidden items-center gap-1 group-hover/assign:flex [@media(hover:none)]:flex">
        <Check size={13} /> Assign to me
      </span>
    </button>
  );
}

export function buildQueueColumns(onAssignToMe: (id: string) => void): ColumnDef<CaseSummary, unknown>[] {
  return [
    {
      id: 'select',
      header: ({ table }) => (
        <input
          type="checkbox"
          checked={table.getIsAllRowsSelected()}
          onChange={table.getToggleAllRowsSelectedHandler()}
          onClick={(e) => e.stopPropagation()}
          aria-label="Select all applications"
          className="h-3.5 w-3.5 rounded-sm border-border-strong accent-accent"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Select ${row.original.id}`}
          className="h-3.5 w-3.5 rounded-sm border-border-strong accent-accent"
        />
      ),
      enableSorting: false,
    },
    {
      accessorKey: 'id',
      header: 'Application',
      cell: ({ row }) => (
        <div>
          <div className="text-body-strong font-medium text-text">{row.original.id}</div>
          <div className="text-caption text-text-tertiary">{row.original.product}</div>
        </div>
      ),
    },
    {
      accessorKey: 'applicantName',
      header: 'Applicant',
      cell: ({ row }) => (
        <div>
          <div className="text-body-strong font-medium text-text">{row.original.applicantName}</div>
          <div className="text-caption text-text-tertiary">{row.original.cnicMasked}</div>
        </div>
      ),
    },
    {
      accessorKey: 'segment',
      header: 'Segment',
      cell: ({ row }) => <span className="text-body text-text-secondary">{getSegmentLabel(row.original.segment)}</span>,
    },
    {
      accessorKey: 'amountPKR',
      header: () => <span className="block text-right">Amount</span>,
      cell: ({ row }) => (
        <span className="block text-right tabular-nums text-text">Rs {row.original.amountPKR.toLocaleString()}</span>
      ),
    },
    {
      accessorKey: 'tenureMonths',
      header: () => <span className="block text-right">Tenure</span>,
      cell: ({ row }) => <span className="block text-right tabular-nums text-text">{row.original.tenureMonths}mo</span>,
    },
    {
      accessorKey: 'recommendation',
      header: 'Recommendation',
      cell: ({ row }) => <DecisionBadge recommendation={row.original.recommendation} pending={row.original.awaitingScoring} />,
    },
    {
      id: 'checklist',
      header: 'Checklist',
      enableSorting: false,
      cell: ({ row }) => {
        const { done, total } = row.original.checklistProgress;
        const pct = total > 0 ? (done / total) * 100 : 0;
        return (
          <div className="flex items-center gap-2">
            <span className="w-10 shrink-0 text-caption tabular-nums text-text-secondary">
              {done}/{total}
            </span>
            <div className="h-1 w-14 overflow-hidden rounded-full bg-surface-muted">
              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: 'ageDays',
      header: () => <span className="block text-right">Age</span>,
      cell: ({ row }) => (
        <span className={cn('block text-right text-body', row.original.ageDays > 3 ? 'font-medium text-warning' : 'text-text-secondary')}>
          {row.original.ageDays}d
        </span>
      ),
    },
    {
      accessorKey: 'assignedTo',
      header: 'Assigned',
      cell: ({ row }) => <AssignedCell caseId={row.original.id} assignedTo={row.original.assignedTo} onAssignToMe={onAssignToMe} />,
    },
  ];
}

export function QueueTable({
  data,
  isLoading,
  onRowClick,
  onAssignToMe,
  rowSelection,
  onRowSelectionChange,
  emptyState,
}: {
  data: CaseSummary[];
  isLoading?: boolean;
  onRowClick: (c: CaseSummary) => void;
  onAssignToMe: (id: string) => void;
  rowSelection: RowSelectionState;
  onRowSelectionChange: (next: RowSelectionState) => void;
  emptyState?: ReactNode;
}) {
  return (
    <>
      {/* Phones get a card per application; the full table is for lg and up. */}
      <div className="lg:hidden">
        <QueueCards data={data} isLoading={isLoading} onRowClick={onRowClick} onAssignToMe={onAssignToMe} emptyState={emptyState} />
      </div>
      <div className="hidden lg:block">
        <DataTable<CaseSummary>
          columns={buildQueueColumns(onAssignToMe)}
          data={data}
          isLoading={isLoading}
          getRowId={(c) => c.id}
          onRowClick={onRowClick}
          enableRowSelection
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          emptyState={emptyState}
        />
      </div>
    </>
  );
}

function QueueCards({
  data,
  isLoading,
  onRowClick,
  onAssignToMe,
  emptyState,
}: {
  data: CaseSummary[];
  isLoading?: boolean;
  onRowClick: (c: CaseSummary) => void;
  onAssignToMe: (id: string) => void;
  emptyState?: ReactNode;
}) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-lg bg-surface-muted" />
        ))}
      </div>
    );
  }
  if (data.length === 0) return <>{emptyState}</>;

  return (
    <ul className="flex flex-col gap-3">
      {data.map((c) => (
        <li key={c.id} className="rounded-lg border border-border bg-surface">
          <button type="button" onClick={() => onRowClick(c)} className="flex w-full flex-col gap-2 p-4 text-left">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-body-strong font-medium text-text">{c.applicantName}</div>
                <div className="text-caption text-text-tertiary">
                  {c.id} · {c.product}
                </div>
              </div>
              <DecisionBadge recommendation={c.recommendation} pending={c.awaitingScoring} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-text-secondary">
              <span className="tabular-nums text-text">Rs {c.amountPKR.toLocaleString()}</span>
              <span>{c.tenureMonths} months</span>
              <span>{getSegmentLabel(c.segment)}</span>
              <span className={cn(c.ageDays > 3 && 'font-medium text-warning')}>{c.ageDays}d old</span>
            </div>
          </button>
          <div className="border-t border-border px-4 py-2.5">
            <AssignedCell caseId={c.id} assignedTo={c.assignedTo} onAssignToMe={onAssignToMe} />
          </div>
        </li>
      ))}
    </ul>
  );
}
