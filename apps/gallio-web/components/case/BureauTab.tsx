// apps/gallio-web/components/case/BureauTab.tsx — brief §7.4 Bureau tab:
// summary figures, facilities table with a 24-month payment-history strip
// (24 small squares, oldest left, coloured by status).
import { ShieldAlert } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Figure } from '@/components/Figure';
import { Group } from '@/components/Surface';
import { EmptyState } from '@/components/EmptyState';
import type { CaseDetail, PaymentHistoryMark } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const MARK_CLASS: Record<PaymentHistoryMark, string> = {
  ontime: 'bg-success',
  late: 'bg-warning',
  default: 'bg-danger',
  no_data: 'bg-border',
};

function PaymentHistoryStrip({ history }: { history: PaymentHistoryMark[] }) {
  return (
    <div className="flex gap-[2px]" title="24 months, oldest first">
      {history.map((mark, i) => (
        <span key={i} className={cn('h-3 w-1.5 rounded-[1px]', MARK_CLASS[mark])} />
      ))}
    </div>
  );
}

export function BureauTab({ caseDetail }: { caseDetail: CaseDetail }) {
  const { bureau, degradedDomains } = caseDetail;

  if (!bureau) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Bureau report unavailable"
        description={
          degradedDomains.includes('bureau')
            ? 'DataCheck Bureau did not respond to the data request. Check the Overview tab for how this affected the recommendation.'
            : 'Waiting on bureau consent — see the checklist.'
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Group className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Figure label="Open facilities" value={String(bureau.openFacilitiesCount)} />
        <Figure label="Total outstanding" value={`Rs ${bureau.totalOutstandingPKR.toLocaleString()}`} />
        <Figure label="Worst delinquency (24m)" value={bureau.worstDelinquency24m} />
        <Figure label="Enquiries (90d)" value={String(bureau.enquiriesLast90d)} />
      </Group>

      <Group title="Facilities">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Lender</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Secured</TableHead>
              <TableHead className="text-right">Limit</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead className="text-right">Instalment</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>24-month history</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bureau.facilities.map((f) => (
              <TableRow key={`${f.lenderName}-${f.type}`}>
                <TableCell className="font-medium text-text">{f.lenderName}</TableCell>
                <TableCell>{f.type}</TableCell>
                <TableCell>{f.secured ? 'Yes' : 'No'}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{f.limitPKR ? `Rs ${f.limitPKR.toLocaleString()}` : '—'}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">Rs {f.outstandingPKR.toLocaleString()}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {f.monthlyInstalmentPKR ? `Rs ${f.monthlyInstalmentPKR.toLocaleString()}` : '—'}
                </TableCell>
                <TableCell className="capitalize">{f.status}</TableCell>
                <TableCell>
                  <PaymentHistoryStrip history={f.paymentHistory24m} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Group>
    </div>
  );
}
