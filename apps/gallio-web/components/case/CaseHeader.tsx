// apps/gallio-web/components/case/CaseHeader.tsx — brief §7.4. Sticky;
// picks up a shadow once the page has scrolled past it (an IntersectionObserver
// on a 1px sentinel placed just above it — AppShell's scroll container isn't
// exposed via ref/context, so this avoids needing to touch that component).
'use client';

import { useEffect, useRef, useState } from 'react';
import { CnicDisplay } from '@/components/CnicDisplay';
import { DecisionBadge } from '@/components/DecisionBadge';
import { Button } from '@/components/ui/button';
import { getSegmentLabel } from '@/lib/labels';
import type { CaseDetail } from '@/lib/types/case';
import { cn } from '@/lib/utils';

export function CaseHeader({
  caseDetail,
  onReveal,
  onReassign,
  primaryAction,
}: {
  caseDetail: CaseDetail;
  onReveal: () => void;
  onReassign: () => void;
  primaryAction?: { label: string; onClick: () => void };
}) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const recommendation = caseDetail.decision?.recommendation;

  return (
    <>
      <div ref={sentinelRef} />
      <div
        className={cn(
          'sticky top-0 z-10 flex flex-col gap-2 border-b border-border bg-surface px-6 py-4 transition-shadow',
          scrolled && 'shadow-float',
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h1 className="text-title font-semibold text-text">{caseDetail.applicant.fullName}</h1>
            <CnicDisplay masked={caseDetail.applicant.cnicMasked} full={caseDetail.applicant.cnicFull} onReveal={onReveal} />
          </div>
          {recommendation && <DecisionBadge recommendation={recommendation} pending={!caseDetail.decision?.decidedAt && caseDetail.status !== 'referred' && caseDetail.status !== 'scored'} />}
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-caption text-text-tertiary">
            <span>{caseDetail.product}</span>
            <span>·</span>
            <span>{getSegmentLabel(caseDetail.segment)}</span>
            <span>·</span>
            <span className="font-mono">{caseDetail.id}</span>
            <span>·</span>
            <span>Rs {caseDetail.amountPKR.toLocaleString()}</span>
            <span>·</span>
            <span>{caseDetail.tenureMonths} months</span>
            <span>·</span>
            <span>{caseDetail.pricing}</span>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={onReassign} className="text-caption font-medium text-text-secondary hover:text-accent-text">
              Assigned: {caseDetail.assignedTo ?? 'Unassigned'} · Reassign
            </button>
            {primaryAction && <Button size="sm" onClick={primaryAction.onClick}>{primaryAction.label}</Button>}
          </div>
        </div>
      </div>
    </>
  );
}
