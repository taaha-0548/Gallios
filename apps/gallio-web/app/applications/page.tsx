// apps/gallio-web/app/applications/page.tsx — Queue (brief §7.3). Replaces
// the old ApplicationTable.tsx (hardcoded sample rows, no filters, no saved
// views) entirely; that component and its test are removed as of this phase
// rather than deferred to Phase 8, since nothing references it any more —
// see REDESIGN_NOTES.md.
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import type { RowSelectionState } from '@tanstack/react-table';
import { Search, Inbox, Check } from 'lucide-react';
import { PageHeader, PageContainer } from '@/components/PageHeader';
import { QueueTable } from '@/components/QueueTable';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/button';
import { useCaseList, caseKeys } from '@/hooks/useCases';
import { getSegmentLabel } from '@/lib/labels';
import { getStaffSession, type StaffSession } from '@/lib/session';
import type { CaseSummary, RecommendationKey, Segment } from '@/lib/types/case';
import { cn } from '@/lib/utils';

type SavedView = 'mine' | 'unassigned' | 'referred' | 'all';

const SAVED_VIEWS: { key: SavedView; label: string }[] = [
  { key: 'mine', label: 'Assigned to me' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'referred', label: 'Referred' },
  { key: 'all', label: 'All' },
];

const RECOMMENDATION_OPTIONS: { key: RecommendationKey; label: string }[] = [
  { key: 'approve', label: 'Approve' },
  { key: 'approve_with_changes', label: 'Approve (counter-offer)' },
  { key: 'refer', label: 'Refer' },
  { key: 'decline', label: 'Decline' },
];

const SEGMENT_OPTIONS: Segment[] = ['corporate', 'cross_sell', 'new_to_bank', 'hnw'];

const AGE_OPTIONS = [
  { key: 'all', label: 'Any age', test: () => true },
  { key: 'lt1', label: '<1 day', test: (d: number) => d < 1 },
  { key: '1-2', label: '1–2 days', test: (d: number) => d >= 1 && d <= 2 },
  { key: '3-5', label: '3–5 days', test: (d: number) => d >= 3 && d <= 5 },
  { key: 'gt5', label: '>5 days', test: (d: number) => d > 5 },
] as const;

function defaultSort(cases: CaseSummary[]): CaseSummary[] {
  // Brief §7.3: "Default sort: Refer first, then oldest first." This is the
  // table's natural row order before any column header is clicked — once an
  // analyst sorts a column, DataTable's own sorting state takes over.
  return [...cases].sort((a, b) => {
    const aRefer = a.recommendation === 'refer' ? 0 : 1;
    const bRefer = b.recommendation === 'refer' ? 0 : 1;
    if (aRefer !== bRefer) return aRefer - bRefer;
    return b.ageDays - a.ageDays;
  });
}

export default function QueuePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: cases, isLoading } = useCaseList();

  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    setSession(getStaffSession());
  }, []);
  const staffName = session?.staff.displayName ?? null;

  const [view, setView] = useState<SavedView>('all');
  const [query, setQuery] = useState('');
  const [recommendationFilter, setRecommendationFilter] = useState<Set<RecommendationKey>>(new Set());
  const [segmentFilter, setSegmentFilter] = useState<Set<Segment>>(new Set());
  const [ageKey, setAgeKey] = useState<(typeof AGE_OPTIONS)[number]['key']>('all');
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  const filtersActive = query.trim() !== '' || recommendationFilter.size > 0 || segmentFilter.size > 0 || ageKey !== 'all';

  function clearFilters() {
    setQuery('');
    setRecommendationFilter(new Set());
    setSegmentFilter(new Set());
    setAgeKey('all');
  }

  const filtered = useMemo(() => {
    const ageTest = AGE_OPTIONS.find((o) => o.key === ageKey)!.test;
    const q = query.trim().toLowerCase();
    let rows = (cases ?? []).filter((c) => {
      if (view === 'mine' && c.assignedTo !== staffName) return false;
      if (view === 'unassigned' && c.assignedTo !== null) return false;
      if (view === 'referred' && c.recommendation !== 'refer') return false;
      if (recommendationFilter.size > 0 && !recommendationFilter.has(c.recommendation)) return false;
      if (segmentFilter.size > 0 && !segmentFilter.has(c.segment)) return false;
      if (!ageTest(c.ageDays)) return false;
      if (q) {
        const last4 = c.cnicMasked.slice(-1); // masked — only the trailing check digit is ever visible here
        const haystack = `${c.applicantName} ${c.id} ${last4}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    rows = defaultSort(rows);
    return rows;
  }, [cases, view, staffName, recommendationFilter, segmentFilter, ageKey, query]);

  const selectedIds = Object.keys(rowSelection).filter((id) => rowSelection[id]);

  function assignToMe(ids: string[]) {
    if (!staffName) return;
    queryClient.setQueryData<CaseSummary[]>(caseKeys.list(), (prev) =>
      (prev ?? []).map((c) => (ids.includes(c.id) ? { ...c, assignedTo: staffName } : c)),
    );
    setRowSelection({});
  }

  function toggleSet<T>(set: Set<T>, value: T, setter: (next: Set<T>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setter(next);
  }

  return (
    <PageContainer>
      <PageHeader title="Applications" subtitle="Credit underwriting queue and consent status" />

      <div className="flex items-center gap-1 overflow-x-auto border-b border-border">
        {SAVED_VIEWS.map((v) => (
          <button
            key={v.key}
            onClick={() => setView(v.key)}
            className={cn(
              'shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-body-strong font-medium transition-colors',
              view === v.key ? 'border-accent text-text' : 'border-transparent text-text-tertiary hover:text-text',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 basis-full items-center sm:min-w-[240px] sm:flex-1 sm:basis-auto gap-2 rounded-md border border-border-strong bg-surface px-3 py-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30">
          <Search size={14} strokeWidth={1.75} className="shrink-0 text-text-tertiary" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, ID, or CNIC digit"
            className="w-full bg-transparent text-body text-text placeholder:text-text-tertiary focus:outline-none"
            // The parent wrapper already gets a visible border-accent + ring via
            // its own focus-within: classes below — this input's outline-none
            // just prevents a second, redundant browser-default ring on top.
          />
        </div>

        <FilterChip
          label="Recommendation"
          count={recommendationFilter.size}
          options={RECOMMENDATION_OPTIONS.map((o) => ({ key: o.key, label: o.label, active: recommendationFilter.has(o.key) }))}
          onToggle={(key) => toggleSet(recommendationFilter, key as RecommendationKey, setRecommendationFilter)}
        />
        <FilterChip
          label="Segment"
          count={segmentFilter.size}
          options={SEGMENT_OPTIONS.map((s) => ({ key: s, label: getSegmentLabel(s), active: segmentFilter.has(s) }))}
          onToggle={(key) => toggleSet(segmentFilter, key as Segment, setSegmentFilter)}
        />
        <div className="flex flex-wrap items-center gap-1">
          {AGE_OPTIONS.map((o) => (
            <button
              key={o.key}
              onClick={() => setAgeKey(o.key)}
              className={cn(
                'h-8 shrink-0 whitespace-nowrap rounded-md border px-2.5 text-caption font-medium transition-colors sm:h-6 sm:px-2',
                ageKey === o.key ? 'border-accent bg-accent-subtle text-accent-text' : 'border-border text-text-tertiary hover:text-text',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>

        {filtersActive && (
          <button onClick={clearFilters} className="text-caption font-medium text-accent-text hover:underline">
            Clear filters
          </button>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="flex items-center justify-between rounded-md border border-accent/30 bg-accent-subtle px-3 py-2">
          <span className="text-body text-text">{selectedIds.length} selected</span>
          <Button size="sm" onClick={() => assignToMe(selectedIds)}>
            <Check size={14} />
            Assign to me
          </Button>
        </div>
      )}

      <QueueTable
        data={filtered}
        isLoading={isLoading}
        onRowClick={(c) => router.push(`/applications/${encodeURIComponent(c.id)}`)}
        onAssignToMe={(id) => assignToMe([id])}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        emptyState={
          filtersActive || view !== 'all' ? (
            <EmptyState icon={Inbox} title="No applications match" description="Try a different saved view or clear your filters." />
          ) : (
            <EmptyState icon={Inbox} title="No applications need your review" description="New applications will appear here." />
          )
        }
      />
    </PageContainer>
  );
}

function FilterChip({
  label,
  count,
  options,
  onToggle,
}: {
  label: string;
  count: number;
  options: { key: string; label: string; active: boolean }[];
  onToggle: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex h-6 items-center gap-1.5 rounded-md border px-2 text-caption font-medium transition-colors',
          count > 0 ? 'border-accent bg-accent-subtle text-accent-text' : 'border-border text-text-tertiary hover:text-text',
        )}
      >
        {label}
        {count > 0 && <span className="rounded-full bg-accent px-1.5 text-white">{count}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-20 mt-1 w-56 rounded-lg border border-border bg-surface p-1 shadow-float">
            {options.map((o) => (
              <button
                key={o.key}
                onClick={() => onToggle(o.key)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-body text-text hover:bg-surface-muted"
              >
                {o.label}
                {o.active && <Check size={14} className="text-accent" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
