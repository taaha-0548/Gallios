// apps/gallio-web/lib/mock/now.ts
// The demo's fixed "now" — every age/KPI computed from the mock fixtures
// uses this instead of the real current date, so the numbers (and any UI
// showing "today" alongside them, e.g. Home's greeting date) stay consistent
// no matter when the demo is actually run. Kept in its own file (rather than
// living in lib/mock/reports.ts, where it originated) so lib/mock/cases.ts
// can also use it without an import cycle.
export const MOCK_NOW = new Date('2026-09-26T16:00:00+05:00');
