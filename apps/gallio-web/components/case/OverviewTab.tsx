// apps/gallio-web/components/case/OverviewTab.tsx — brief §7.4 Overview:
// compact DecisionBanner, top 3 reasons, key figures, 5 most recent
// Timeline events.
import { DecisionBanner } from '@/components/DecisionBanner';
import { Timeline } from '@/components/Timeline';
import { Callout } from '@/components/Callout';
import { Group, Panel } from '@/components/Surface';
import { EmptyState } from '@/components/EmptyState';
import { Figure } from '@/components/Figure';
import { CheckCircle2, XCircle, FileClock, AlertTriangle } from 'lucide-react';
import type { CaseDetail } from '@/lib/types/case';

const DOMAIN_NAME: Record<string, string> = { bureau: 'DataCheck Bureau', banking: 'the bank', fbr: 'FBR', wallet: 'the wallet provider' };

export function OverviewTab({ caseDetail }: { caseDetail: CaseDetail }) {
  const { decision } = caseDetail;

  if (!decision) {
    return (
      <EmptyState
        icon={FileClock}
        title="No recommendation yet"
        description="This application is still gathering consented data and documents. Check the checklist for what's outstanding."
      />
    );
  }

  const topReasons = [...decision.reasons].sort((a, b) => b.impact - a.impact).slice(0, 3);

  return (
    <div className="flex flex-col gap-5">
      {caseDetail.degradedDomains.map((domain) => (
        <Callout
          key={domain}
          tone="warning"
          icon={AlertTriangle}
          title={`${DOMAIN_NAME[domain] ?? domain} report unavailable`}
          description="The system referred this case instead of deciding automatically."
        />
      ))}

      <DecisionBanner decision={decision} compact />

      <Group title="Top reasons">
        <div className="flex flex-col gap-2">
          {topReasons.map((r) => (
            <div key={r.code} className="flex items-start gap-2 text-body">
              {r.direction === 'helps' ? (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
              ) : (
                <XCircle size={15} className="mt-0.5 shrink-0 text-danger" />
              )}
              <span className="text-text">{r.label}</span>
            </div>
          ))}
        </div>
      </Group>

      <Group title="Key figures" className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Figure label="Net income (verified)" value={`Rs ${decision.dbr.netIncomePKR.toLocaleString()}`} />
        <Figure label="Debt burden" value={`${(decision.dbr.dbrRatio * 100).toFixed(1)}%`} />
        <Figure label="Existing exposure" value={`Rs ${(caseDetail.bureau?.totalOutstandingPKR ?? 0).toLocaleString()}`} />
        <Figure label="Requested vs affordable" value={`Rs ${caseDetail.amountPKR.toLocaleString()} vs Rs ${decision.recommendedAmountPKR.toLocaleString()}`} />
      </Group>

      <Panel className="p-4">
        <h3 className="mb-3 text-title-sm font-semibold text-text">Recent activity</h3>
        <Timeline events={caseDetail.audit.slice(-5).reverse()} />
      </Panel>
    </div>
  );
}
