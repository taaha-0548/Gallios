// apps/gallio-web/components/StatusPill.tsx
// Stripe Dashboard's own status convention: a small filled, rounded-full pill —
// tinted background + colored text + a same-color dot — rather than a bare dot.
export type StatusTone = 'pending' | 'granted' | 'denied' | 'expired' | 'revoked' | 'neutral';

// A hairline same-tone border (rather than a flat tint fill alone) so the
// pill reads as a defined chip, not a color smear — the "1px inner border"
// depth treatment applied consistently with MetricCard/stat tiles below.
const TONE_CLASSES: Record<StatusTone, string> = {
  pending: 'border border-status-pending/25 bg-status-pending/15 text-status-pending',
  granted: 'border border-status-granted/25 bg-status-granted/15 text-status-granted',
  denied: 'border border-status-denied/25 bg-status-denied/15 text-status-denied',
  expired: 'border border-status-expired/25 bg-status-expired/15 text-status-expired',
  revoked: 'border border-status-revoked/25 bg-status-revoked/15 text-status-revoked',
  neutral: 'border border-muted/25 bg-muted/15 text-muted',
};

const DOT_CLASSES: Record<StatusTone, string> = {
  pending: 'bg-status-pending',
  granted: 'bg-status-granted',
  denied: 'bg-status-denied',
  expired: 'bg-status-expired',
  revoked: 'bg-status-revoked',
  neutral: 'bg-muted',
};

export function StatusPill({ tone, label }: { tone: StatusTone; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${TONE_CLASSES[tone]}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[tone]}`} />
      {label}
    </span>
  );
}
