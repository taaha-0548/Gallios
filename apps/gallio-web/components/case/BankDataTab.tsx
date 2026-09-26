// apps/gallio-web/components/case/BankDataTab.tsx — brief §7.4 Bank data:
// per-institution summary, cash-flow + daily-balance charts, income sources.
import { CheckCircle2, Landmark, XCircle } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CashFlowChart } from '@/components/charts/CashFlowChart';
import { DailyBalanceChart } from '@/components/charts/DailyBalanceChart';
import { Group } from '@/components/Surface';
import { EmptyState } from '@/components/EmptyState';
import type { CaseDetail } from '@/lib/types/case';

export function BankDataTab({ caseDetail }: { caseDetail: CaseDetail }) {
  const { bankData, degradedDomains } = caseDetail;

  if (!bankData) {
    return (
      <EmptyState
        icon={Landmark}
        title={degradedDomains.includes('banking') ? 'Bank data unavailable' : 'Bank data not yet received'}
        description={
          degradedDomains.includes('banking')
            ? 'The bank did not respond to the data request. Check the Overview tab for how this affected the recommendation.'
            : 'Waiting on banking consent — see the checklist.'
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Group title="Accounts">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Institution</TableHead>
              <TableHead>Account type</TableHead>
              <TableHead className="text-right">Months of history</TableHead>
              <TableHead className="text-right">Average balance</TableHead>
              <TableHead className="text-right">Avg monthly inflow</TableHead>
              <TableHead>Salary detected</TableHead>
              <TableHead>Consent</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bankData.accounts.map((acc) => (
              <TableRow key={acc.institutionName}>
                <TableCell className="font-medium text-text">{acc.institutionName}</TableCell>
                <TableCell>{acc.accountType}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{acc.monthsOfHistory}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">Rs {acc.avgBalancePKR.toLocaleString()}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">Rs {acc.avgMonthlyInflowPKR.toLocaleString()}</TableCell>
                <TableCell>
                  {acc.salaryDetected ? (
                    <CheckCircle2 size={15} className="text-success" />
                  ) : (
                    <XCircle size={15} className="text-text-tertiary" />
                  )}
                </TableCell>
                <TableCell className="capitalize">{acc.consentStatus}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Group>

      <CashFlowChart data={bankData.monthlyCashFlow} institutions={bankData.accounts.map((a) => a.institutionName).join(', ')} />

      {caseDetail.decision && <DailyBalanceChart data={bankData.dailyBalance} instalmentPKR={caseDetail.decision.instalmentPKR} />}

      <Group title="Income sources">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Frequency</TableHead>
              <TableHead className="text-right">Average amount</TableHead>
              <TableHead>Last received</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bankData.incomeSources.map((src) => (
              <TableRow key={src.source}>
                <TableCell className="font-medium text-text">{src.source}</TableCell>
                <TableCell>{src.frequency}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">Rs {src.avgAmountPKR.toLocaleString()}</TableCell>
                <TableCell>{src.lastReceivedAt}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Group>
    </div>
  );
}
