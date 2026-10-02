// apps/gallio-web/components/case/DataSourceList.tsx — every data source the
// decision touched and on what authority: a consent receipt (its id in mono,
// the one place an identifier is a data reference), a declaration clause, or
// "not used". A source that wasn't used reads as a dashed ring, not just grey.
import { StatusMark } from '@/components/StatusMark';
import { DecisionCard } from './DecisionCard';
import type { DataSourceItem } from '@/lib/types/case';

function Authority({ source }: { source: DataSourceItem }) {
  if (source.consentReceiptId) {
    return (
      <>
        Consent receipt <span className="font-mono text-accent-text">{source.consentReceiptId}</span>
        {source.consentExpiresAt ? `, expires ${source.consentExpiresAt}` : ''}
      </>
    );
  }
  return <>{source.authorityNote}</>;
}

export function DataSourceList({ sources, highlighted }: { sources: DataSourceItem[]; highlighted?: boolean }) {
  return (
    <DecisionCard id="section-sources" title="Data sources" size="md" highlighted={highlighted}>
      <ul>
        {sources.map((s) => (
          <li key={s.name} className="flex items-start gap-3 border-t border-surface-muted py-3">
            <span className="mt-1.5">
              <StatusMark tone={s.used ? 'success' : 'neutral'} shape={s.used ? 'solid' : 'dashed-ring'} size={10} />
            </span>
            <div className="flex grow flex-col gap-1">
              <div className="flex justify-between gap-2">
                <span className="text-body-strong font-medium text-text">{s.name}</span>
                {s.coveragePeriod && <span className="text-caption text-text-tertiary">{s.coveragePeriod}</span>}
              </div>
              <span className="text-caption text-text-tertiary">
                <Authority source={s} />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </DecisionCard>
  );
}
