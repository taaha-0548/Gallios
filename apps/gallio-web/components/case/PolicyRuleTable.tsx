// apps/gallio-web/components/case/PolicyRuleTable.tsx — "Policy rules": every
// rule the case was checked against, failures first, each with who owns the
// rule, the applicant's value, the limit, and a result that is a status mark
// plus a word (never colour alone).
import { SourceChip } from '@/components/SourceChip';
import { StatusMark, type StatusMarkShape, type StatusMarkTone } from '@/components/StatusMark';
import { policyLabel } from '@/lib/decisionView';
import type { PolicyCheckResult, PolicyCheckRow } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const RESULT: Record<PolicyCheckResult, { label: string; tone: StatusMarkTone; shape: StatusMarkShape; badge: string }> = {
  fail: { label: 'Fail', tone: 'danger', shape: 'solid', badge: 'bg-danger-bg text-danger' },
  pass: { label: 'Pass', tone: 'success', shape: 'solid', badge: 'bg-success-bg text-success' },
  not_applicable: { label: 'Not applicable', tone: 'neutral', shape: 'dashed-ring', badge: 'bg-neutral-bg text-neutral' },
};

const ORDER: PolicyCheckResult[] = ['fail', 'not_applicable', 'pass'];

export function PolicyRuleTable({
  rows,
  policyVersion,
  id = 'section-policy',
  highlighted,
}: {
  rows: PolicyCheckRow[];
  policyVersion: string;
  id?: string;
  highlighted?: boolean;
}) {
  const ordered = [...rows].sort((a, b) => ORDER.indexOf(a.result) - ORDER.indexOf(b.result));

  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        'scroll-mt-4 overflow-hidden rounded-lg border bg-surface transition-shadow',
        highlighted ? 'border-accent ring-2 ring-accent/30' : 'border-border',
      )}
    >
      <div className="flex flex-col gap-0.5 px-6 pb-3 pt-5">
        <h3 id={`${id}-title`} className="text-title-sm font-semibold text-text">
          Policy rules
        </h3>
        <p className="text-section-subtitle text-text-tertiary">Evaluated against {policyLabel(policyVersion)}. Failed rules first.</p>
      </div>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="bg-canvas text-caption font-medium text-text-tertiary">
            <th className="px-4 py-2.5 font-medium">Rule</th>
            <th className="px-4 py-2.5 font-medium">Source</th>
            <th className="px-4 py-2.5 text-right font-medium">Applicant</th>
            <th className="px-4 py-2.5 text-right font-medium">Limit</th>
            <th className="px-4 py-2.5 font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => {
            const r = RESULT[row.result];
            return (
              <tr key={row.rule} className="border-t border-surface-muted text-body">
                <td className="px-4 py-3 text-text">{row.rule}</td>
                <td className="px-4 py-3">
                  <SourceChip>{row.source}</SourceChip>
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-text">{row.applicantValue}</td>
                <td className="px-4 py-3 text-right tabular-nums text-text-tertiary">{row.limit}</td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 text-caption font-medium',
                      r.badge,
                    )}
                  >
                    <StatusMark tone={r.tone} shape={r.shape} size={8} />
                    {r.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
