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
      <div className="flex flex-col gap-0.5 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <h3 id={`${id}-title`} className="text-title-sm font-semibold text-text">
          Policy rules
        </h3>
        <p className="text-section-subtitle text-text-tertiary">Evaluated against {policyLabel(policyVersion)}. Failed rules first.</p>
      </div>
      {/* Phones: one block per rule, since five columns do not fit. */}
      <ul className="md:hidden">
        {ordered.map((row) => {
          const r = RESULT[row.result];
          return (
            <li key={row.rule} className="flex flex-col gap-2 border-t border-surface-muted px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <span className="text-body text-text">{row.rule}</span>
                <span
                  className={cn(
                    'inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 text-caption font-medium',
                    r.badge,
                  )}
                >
                  <StatusMark tone={r.tone} shape={r.shape} size={8} />
                  {r.label}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 text-body">
                <div>
                  <dt className="text-caption text-text-tertiary">Applicant</dt>
                  <dd className="tabular-nums text-text">{row.applicantValue}</dd>
                </div>
                <div>
                  <dt className="text-caption text-text-tertiary">Limit</dt>
                  <dd className="tabular-nums text-text-tertiary">{row.limit}</dd>
                </div>
              </dl>
              <span>
                <SourceChip>{row.source}</SourceChip>
              </span>
            </li>
          );
        })}
      </ul>
      <table className="hidden w-full border-collapse text-left md:table">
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
