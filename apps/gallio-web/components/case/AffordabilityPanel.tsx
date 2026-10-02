// apps/gallio-web/components/case/AffordabilityPanel.tsx — "Affordability":
// how much of verified net income goes to repayments at the requested amount
// and at the recommended offer (DbrBars), then the amounts on the table
// (OfferCards).
import { DbrBars } from './DbrBars';
import { DecisionCard } from './DecisionCard';
import { OfferCards } from './OfferCards';
import { getOfferDbr } from '@/lib/decisionView';
import type { Decision } from '@/lib/types/case';

export function AffordabilityPanel({
  decision,
  requestedAmountPKR,
  highlighted,
}: {
  decision: Decision;
  requestedAmountPKR: number;
  highlighted?: boolean;
}) {
  return (
    <DecisionCard
      id="section-affordability"
      title="Affordability"
      highlighted={highlighted}
      subtitle={`Share of verified net income (Rs ${decision.dbr.netIncomePKR.toLocaleString()}) committed to repayments.${decision.rateNote ? ` ${decision.rateNote}.` : ''}`}
      className="gap-4"
    >
      <DbrBars requested={decision.dbr} offer={getOfferDbr(decision)} />
      {decision.counterOffers.length > 0 && <OfferCards offers={decision.counterOffers} requestedAmountPKR={requestedAmountPKR} />}
    </DecisionCard>
  );
}
