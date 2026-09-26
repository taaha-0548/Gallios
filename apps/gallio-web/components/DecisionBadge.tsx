// apps/gallio-web/components/DecisionBadge.tsx — brief §5.1 fixed mapping:
// Approve -> success+CheckCircle2; Approve with changes -> success+
// CheckCircle2+"counter-offer"; Refer -> warning+UserRoundSearch;
// Decline -> danger+XCircle; Pending -> info+Clock.
import { CheckCircle2, Clock, UserRoundSearch, XCircle } from 'lucide-react';
import { StatusBadge } from './StatusBadge';
import type { RecommendationKey } from '@/lib/types/case';

const MAP: Record<RecommendationKey, { tone: Parameters<typeof StatusBadge>[0]['tone']; icon: typeof CheckCircle2; label: string }> = {
  approve: { tone: 'success', icon: CheckCircle2, label: 'Approve' },
  approve_with_changes: { tone: 'success', icon: CheckCircle2, label: 'Approve (counter-offer)' },
  refer: { tone: 'warning', icon: UserRoundSearch, label: 'Refer' },
  decline: { tone: 'danger', icon: XCircle, label: 'Decline' },
};

export function DecisionBadge({ recommendation, pending = false }: { recommendation: RecommendationKey; pending?: boolean }) {
  if (pending) return <StatusBadge tone="info" icon={Clock} label="Pending" />;
  const { tone, icon, label } = MAP[recommendation];
  return <StatusBadge tone={tone} icon={icon} label={label} />;
}
