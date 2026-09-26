// apps/gallio-web/components/case/AffordabilityPanel.tsx — brief §7.4 #4:
// DbrBar chart, a breakdown table, and CounterOfferCards.
import { DbrBar } from '@/components/charts/DbrBar';
import { CounterOfferCards } from './CounterOfferCards';
import { Group } from '@/components/Surface';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import type { CounterOffer, DbrBreakdown } from '@/lib/types/case';

const ROWS: { key: keyof DbrBreakdown; label: string }[] = [
  { key: 'netIncomePKR', label: 'Net income' },
  { key: 'existingInstalmentsPKR', label: 'Existing instalments' },
  { key: 'cardObligationPKR', label: 'Card obligation' },
  { key: 'rentPKR', label: 'Rent' },
  { key: 'newInstalmentPKR', label: 'New instalment' },
];

export function AffordabilityPanel({
  dbr,
  counterOffers,
  onUseOffer,
}: {
  dbr: DbrBreakdown;
  counterOffers: CounterOffer[];
  onUseOffer?: (offer: CounterOffer) => void;
}) {
  const total = ROWS.slice(1).reduce((sum, r) => sum + (dbr[r.key] as number), 0);

  return (
    <div className="flex flex-col gap-4">
      <Group title="Affordability">
        <DbrBar dbr={dbr} />
      </Group>

      <Table>
        <TableBody>
          {ROWS.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="text-text-secondary">{r.label}</TableCell>
              <TableCell className="text-right font-mono tabular-nums text-text">Rs {(dbr[r.key] as number).toLocaleString()}</TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="font-medium text-text">Total obligations</TableCell>
            <TableCell className="text-right font-mono tabular-nums font-medium text-text">Rs {total.toLocaleString()}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell className="font-medium text-text">Debt burden</TableCell>
            <TableCell className="text-right font-mono tabular-nums font-medium text-text">{(dbr.dbrRatio * 100).toFixed(1)}%</TableCell>
          </TableRow>
        </TableBody>
      </Table>

      {counterOffers.length > 0 && (
        <Group title="Counter-offers">
          <CounterOfferCards offers={counterOffers} onUseOffer={onUseOffer} />
        </Group>
      )}
    </div>
  );
}
