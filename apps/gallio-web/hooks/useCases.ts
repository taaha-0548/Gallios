// apps/gallio-web/hooks/useCases.ts
//
// TanStack Query hooks over the mock case data (brief §10 — "Use TanStack
// Query for all fetching, with query keys per case and tab"). Every case's
// list/detail is currently mock-only (see lib/dataSource.ts's module comment
// for why); these hooks still go through useQuery so components don't need
// to change when a real per-case endpoint exists later — only queryFn would.
import { useQuery } from '@tanstack/react-query';
import { MOCK_CASES, MOCK_CASE_SUMMARIES, getMockCaseById } from '@/lib/mock/cases';
import { applicationToCaseDetail, applicationToSummary, getApplication, listApplications } from '@/lib/applications';
import type { CaseDetail, CaseSummary, ConsentRecord } from '@/lib/types/case';

export const caseKeys = {
  all: ['cases'] as const,
  list: () => [...caseKeys.all, 'list'] as const,
  detail: (id: string) => [...caseKeys.all, 'detail', id] as const,
  tab: (id: string, tab: string) => [...caseKeys.detail(id), tab] as const,
};

/** Queue/Home list — brief §7.2/§7.3. */
export function useCaseList() {
  return useQuery<CaseSummary[]>({
    queryKey: caseKeys.list(),
    queryFn: async () => {
      // Applications captured at intake sit above the fixed demo cases. A failure to load them (backend down) must not
      // hide the rest of the queue.
      const created = await listApplications().catch(() => []);
      return [...created.map(applicationToSummary), ...MOCK_CASE_SUMMARIES];
    },
    staleTime: 30_000,
  });
}

export interface ConsentRow {
  applicationId: string;
  applicantName: string;
  consent: ConsentRecord;
}

/** Every consent record across all applications (the Consents page). Mock-only, like the rest of the case data. */
export function useAllConsents() {
  return useQuery<ConsentRow[]>({
    queryKey: [...caseKeys.all, 'consents'] as const,
    queryFn: async () =>
      MOCK_CASES.flatMap((c) =>
        c.consents.map((consent) => ({ applicationId: c.id, applicantName: c.applicant.fullName, consent })),
      ),
    staleTime: Infinity,
  });
}

/** Full case workspace — brief §7.4. */
export function useCaseDetail(id: string) {
  return useQuery<CaseDetail>({
    queryKey: caseKeys.detail(id),
    queryFn: async () => {
      const found = getMockCaseById(id);
      if (found) return found;
      const created = await getApplication(id).catch(() => null);
      if (created) return applicationToCaseDetail(created);
      throw new Error(`No application found with ID "${id}".`);
    },
    enabled: Boolean(id),
    staleTime: Infinity,
  });
}

// Per-tab selector hooks — each exposes only the slice a given case-workspace
// tab needs, under its own query key namespace (caseKeys.tab), while reading
// from the same cached detail query so there's one fetch per case, not one
// per tab. Components should prefer these over useCaseDetail directly once
// Phase 4 wires the actual tabs, so a future split to real per-tab endpoints
// only changes queryFn here, not every consumer.
export function useCaseBankData(id: string) {
  const query = useCaseDetail(id);
  return useQuery({
    queryKey: caseKeys.tab(id, 'bank_data'),
    queryFn: async () => query.data?.bankData ?? null,
    enabled: query.isSuccess,
  });
}

export function useCaseBureau(id: string) {
  const query = useCaseDetail(id);
  return useQuery({
    queryKey: caseKeys.tab(id, 'bureau'),
    queryFn: async () => query.data?.bureau ?? null,
    enabled: query.isSuccess,
  });
}

export function useCaseDocuments(id: string) {
  const query = useCaseDetail(id);
  return useQuery({
    queryKey: caseKeys.tab(id, 'documents'),
    queryFn: async () => query.data?.documents ?? [],
    enabled: query.isSuccess,
  });
}

export function useCaseDecision(id: string) {
  const query = useCaseDetail(id);
  return useQuery({
    queryKey: caseKeys.tab(id, 'decision'),
    queryFn: async () => query.data?.decision ?? null,
    enabled: query.isSuccess,
  });
}

export function useCaseAudit(id: string) {
  const query = useCaseDetail(id);
  return useQuery({
    queryKey: caseKeys.tab(id, 'audit'),
    queryFn: async () => query.data?.audit ?? [],
    enabled: query.isSuccess,
  });
}
