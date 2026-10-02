// apps/gallio-web/components/case/OfferCards.tsx — the amounts on the table.
// Solid accent border: the recommended offer. Plain border: an alternative
// that passes policy. Dashed border: an amount that fails the debt-burden
// limit (which one "fails" is computed from the offer's own debt burden, not
// stored on it).
import { isOverLimit } from '@/lib/decisionView';
import type { CounterOffer } from '@/lib/types/case';
import { cn } from '@/lib/utils';

function labelFor(offer: CounterOffer, recommended: CounterOffer | undefined, requestedAmountPKR: number) {
  if (offer.recommended) return 'Recommended';
  if (isOverLimit(offer.resultingDbr)) return offer.amountPKR === requestedAmountPKR ? 'As requested' : 'Over the limit';
  if (recommended && offer.tenureMonths > recommended.tenureMonths) return 'Longer tenure';
  return 'Alternative';
}

export function OfferCards({ offers, requestedAmountPKR }: { offers: CounterOffer[]; requestedAmountPKR: number }) {
  const recommended = offers.find((o) => o.recommended);

  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {offers.map((offer) => {
        const fails = isOverLimit(offer.resultingDbr);
        const label = labelFor(offer, recommended, requestedAmountPKR);
        return (
          <li
            key={offer.id}
            data-variant={offer.recommended ? 'recommended' : fails ? 'fails' : 'alternative'}
            className={cn(
              'flex flex-col gap-1 rounded-lg px-4 py-3.5',
              offer.recommended && 'border-thin border-accent',
              !offer.recommended && !fails && 'border border-border',
              fails && !offer.recommended && 'border border-dashed border-border-strong',
            )}
          >
            <span
              className={cn(
                'text-caption font-medium',
                offer.recommended ? 'text-accent-text' : fails ? 'text-danger' : 'text-text-tertiary',
              )}
            >
              {label}
            </span>
            <span
              className={cn(
                'text-title font-semibold tabular-nums',
                fails && !offer.recommended ? 'text-text-tertiary' : 'text-text',
              )}
            >
              Rs {offer.amountPKR.toLocaleString()}
            </span>
            <span className="text-section-subtitle text-text-secondary">
              {offer.tenureMonths} months, Rs {offer.instalmentPKR.toLocaleString()}/mo, DBR {(offer.resultingDbr * 100).toFixed(1)}%
            </span>
          </li>
        );
      })}
    </ul>
  );
}
