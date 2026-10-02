// apps/gallio-web/components/case/OutcomeSection.tsx — the top card of the
// Decision tab: what the system recommends (or what the analyst decided), the
// amount and tenure, the reason in plain words (English or Urdu), and the four
// figures that matter. The decision path strip sits underneath as children.
'use client';

import { useState } from 'react';
import { StatusMark } from '@/components/StatusMark';
import { FigureGroup, type FigureTone } from '@/components/FigureGroup';
import { OUTCOME_META, getDecidedMeta, getOfferDbr, isOverLimit, type OutcomeTone } from '@/lib/decisionView';
import type { CaseDetail } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const TONE_TEXT: Record<OutcomeTone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

const pct = (ratio: number) => `${(ratio * 100).toFixed(1)}%`;
const rs = (n: number) => `Rs ${n.toLocaleString()}`;

export function OutcomeSection({ caseDetail, children }: { caseDetail: CaseDetail; children?: React.ReactNode }) {
  const decision = caseDetail.decision!;
  const [language, setLanguage] = useState<'en' | 'ur'>('en');

  const meta = OUTCOME_META[decision.recommendation];
  const decided = getDecidedMeta(decision);
  const tone = decided?.tone ?? meta.tone;
  const heading = decided ? `${decided.label} by ${decision.decidedBy}` : meta.label;
  const isDecline = decision.recommendation === 'decline';

  const offerDbr = getOfferDbr(decision);
  const dbrShown = offerDbr?.dbrRatio ?? decision.dbr.dbrRatio;
  const dbrTone: FigureTone = isOverLimit(dbrShown) ? 'danger' : 'success';

  const figures: { label: string; value: string; tone?: FigureTone }[] = isDecline
    ? [
        { label: 'Credit score', value: String(decision.scoreBand.score) },
        { label: 'Debt burden at requested', value: pct(decision.dbr.dbrRatio), tone: dbrTone },
      ]
    : [
        { label: 'Monthly instalment', value: rs(decision.instalmentPKR) },
        { label: 'Debt burden', value: pct(dbrShown), tone: dbrTone },
        { label: 'Customer receives', value: rs(decision.netDisbursementPKR) },
        ...(decision.confidence ? [{ label: 'Confidence', value: decision.confidence }] : []),
      ];

  return (
    <section aria-label="Outcome" className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-4 sm:p-6">
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-start">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <StatusMark tone={tone} size={12} />
            <span className={cn('text-title-sm font-semibold', TONE_TEXT[tone])}>{heading}</span>
          </div>

          {!isDecline && (
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span className="whitespace-nowrap text-figure font-semibold tabular-nums text-text">{rs(decision.recommendedAmountPKR)}</span>
              <span className="text-title-sm text-text-secondary">over {decision.tenureMonths} months</span>
            </div>
          )}

          <p
            lang={language === 'ur' ? 'ur' : 'en'}
            dir={language === 'ur' ? 'rtl' : 'ltr'}
            className={cn('max-w-xl text-body text-text-secondary', language === 'ur' && 'font-urdu leading-loose')}
          >
            {decision.explanation[language] || decision.explanation.en}
          </p>

          <div role="group" aria-label="Language" className="flex gap-1">
            {(['en', 'ur'] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={language === l}
                onClick={() => setLanguage(l)}
                className={cn(
                  'rounded-md px-2 py-0.5 text-caption font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  language === l ? 'bg-accent-subtle text-accent-text' : 'text-text-tertiary hover:text-text',
                )}
              >
                {l === 'en' ? 'English' : 'اردو'}
              </button>
            ))}
          </div>
        </div>

        <FigureGroup items={figures} />
      </div>

      {children && <div className="border-t border-surface-muted pt-5">{children}</div>}
    </section>
  );
}
