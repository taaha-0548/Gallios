// apps/gallio-web/components/case/PolicyCheckTable.tsx — brief §7.4 #3.
import { CheckCircle2, MinusCircle, XCircle } from 'lucide-react';
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { PolicyCheckResult, PolicyCheckRow } from '@/lib/types/case';

const RESULT_META: Record<PolicyCheckResult, { tone: BadgeTone; icon: typeof CheckCircle2; label: string }> = {
  pass: { tone: 'success', icon: CheckCircle2, label: 'Pass' },
  fail: { tone: 'danger', icon: XCircle, label: 'Fail' },
  not_applicable: { tone: 'neutral', icon: MinusCircle, label: 'Not available' },
};

export function PolicyCheckTable({ rows }: { rows: PolicyCheckRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Rule</TableHead>
          <TableHead>Source</TableHead>
          <TableHead>Applicant value</TableHead>
          <TableHead>Limit</TableHead>
          <TableHead>Result</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const meta = RESULT_META[row.result];
          return (
            <TableRow key={row.rule}>
              <TableCell className="text-text">{row.rule}</TableCell>
              <TableCell className="text-text-tertiary">{row.source}</TableCell>
              <TableCell className="font-mono tabular-nums">{row.applicantValue}</TableCell>
              <TableCell className="font-mono tabular-nums">{row.limit}</TableCell>
              <TableCell>
                <StatusBadge tone={meta.tone} icon={meta.icon} label={meta.label} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
