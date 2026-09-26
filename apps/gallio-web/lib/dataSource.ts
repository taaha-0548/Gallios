// apps/gallio-web/lib/dataSource.ts
//
// Brief §10: "Switch between mock and live via NEXT_PUBLIC_DATA_SOURCE=mock|live."
//
// Honesty boundary this switch actually respects: there is no backend
// endpoint that lists applications or persists a case (ApplicationTable.tsx's
// own pre-redesign comment already noted "no backend Cases table exists").
// So the Queue list and a case's applicant/bank/bureau/document/audit data
// are **always** mock — that's not a gap this switch closes, it's a gap that
// doesn't exist to close (see REDESIGN_NOTES.md). What this switch actually
// controls is narrower: whether the Decision tab's scoring is computed by
// calling the real executeScoring API (via lib/adapters/scoring.ts) or read
// from the case's mock Decision — and only for a case whose backendUseCase
// is set (car_loan only today; see lib/types/case.ts).
export type DataSource = 'mock' | 'live';

export function getDataSource(): DataSource {
  const raw = process.env.NEXT_PUBLIC_DATA_SOURCE;
  return raw === 'live' ? 'live' : 'mock';
}
