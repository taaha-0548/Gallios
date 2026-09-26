// apps/gallio-web/components/case/CounterOfferCards.tsx — brief §7.4 #4.
import { Panel } from '@/components/Surface';
import { Button } from '@/components/ui/button';
import type { CounterOffer } from '@/lib/types/case';
import { cn } from '@/lib/utils';

export function CounterOfferCards({ offers, onUseOffer }: { offers: CounterOffer[]; onUseOffer?: (offer: CounterOffer) => void }) {
  if (offers.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {offers.map((offer) => (
        <Panel key={offer.id} className={cn('flex flex-col gap-2 p-4', offer.recommended && 'border-accent')}>
          {offer.recommended && <span className="w-fit rounded-full bg-accent-subtle px-2 py-0.5 text-caption font-medium text-accent-text">Recommended</span>}
          <span className="text-title-sm font-semibold text-text">Rs {offer.amountPKR.toLocaleString()}</span>
          <span className="text-caption text-text-tertiary">{offer.tenureMonths} months</span>
          <div className="mt-1 flex flex-col gap-1 text-caption text-text-secondary">
            <span>Instalment: Rs {offer.instalmentPKR.toLocaleString()}/mo</span>
            <span>Resulting debt burden: {(offer.resultingDbr * 100).toFixed(1)}%</span>
          </div>
          <Button variant="secondary" size="sm" className="mt-2 justify-center" onClick={() => onUseOffer?.(offer)}>
            Use this offer
          </Button>
        </Panel>
      ))}
    </div>
  );
}
