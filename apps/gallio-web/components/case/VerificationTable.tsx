// apps/gallio-web/components/case/VerificationTable.tsx — brief §7.4 #6:
// declared vs verified, with a dot-plot figure for numeric rows.
// ExposureReconciliation is nested inside (brief: "sits inside this").
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { DeclaredVsVerifiedDotPlot } from '@/components/DeclaredVsVerifiedDotPlot';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Group } from '@/components/Surface';
import { CheckCircle2, HelpCircle, XCircle } from 'lucide-react';
import type { ExposureMatch, VerificationResult, VerificationRow } from '@/lib/types/case';

const RESULT_META: Record<VerificationResult, { tone: BadgeTone; icon: typeof CheckCircle2; label: string }> = {
  match: { tone: 'success', icon: CheckCircle2, label: 'Match' },
  mismatch_within_tolerance: { tone: 'warning', icon: HelpCircle, label: 'Within tolerance' },
  mismatch: { tone: 'danger', icon: XCircle, label: 'Mismatch' },
  undisclosed: { tone: 'danger', icon: XCircle, label: 'Undisclosed' },
};

export function VerificationTable({ rows, exposureMatches }: { rows: VerificationRow[]; exposureMatches: ExposureMatch[] }) {
  return (
    <div className="flex flex-col gap-4">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead>Declared</TableHead>
            <TableHead>Verified</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const meta = RESULT_META[row.result];
            return (
              <TableRow key={row.item}>
                <TableCell className="text-text">
                  {row.item}
                  <span className="ml-1 text-caption text-text-tertiary">({row.declaredFormRef})</span>
                </TableCell>
                <TableCell colSpan={row.declaredNumeric !== undefined && row.verifiedNumeric !== undefined ? 2 : 1}>
                  {row.declaredNumeric !== undefined && row.verifiedNumeric !== undefined ? (
                    <DeclaredVsVerifiedDotPlot
                      declared={row.declaredNumeric}
                      verified={row.verifiedNumeric}
                      undisclosed={row.result === 'undisclosed'}
                    />
                  ) : (
                    row.declaredValue
                  )}
                </TableCell>
                {row.declaredNumeric === undefined && <TableCell>{row.verifiedValue}</TableCell>}
                <TableCell className="text-text-tertiary">{row.source}</TableCell>
                <TableCell>
                  <StatusBadge tone={meta.tone} icon={meta.icon} label={meta.label} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {exposureMatches.length > 0 && (
        <Group title="Exposure reconciliation">
          <div className="flex flex-col">
            {exposureMatches.map((m, i) => (
              <div key={i} className="flex items-center justify-between border-b border-border py-2 text-body last:border-b-0">
                <span className="text-text-secondary">{m.declaredLenderName ?? '—'}</span>
                <span className="text-text-tertiary">↔</span>
                <span className={m.matched ? 'text-text' : 'font-medium text-danger'}>
                  {m.bureauLenderName ?? '—'}
                  {!m.matched && ' (Not declared)'}
                </span>
                <span className="font-mono tabular-nums text-text">Rs {m.amountPKR.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </Group>
      )}
    </div>
  );
}
