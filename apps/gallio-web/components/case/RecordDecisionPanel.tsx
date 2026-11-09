// apps/gallio-web/components/case/RecordDecisionPanel.tsx — "Record decision":
// the analyst picks what happens next. Options come from the case's own
// offers (never typed in). Choosing something other than what the system
// recommended, or declining, requires a written reason; the primary button's
// label follows the choice; submitting asks for confirmation first.
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DecisionCard } from './DecisionCard';
import { getDecidedMeta, isOverLimit } from '@/lib/decisionView';
import type { CounterOffer, Decision } from '@/lib/types/case';
import { cn } from '@/lib/utils';

export type AnalystAction = 'approve_recommended' | 'approve_counter_offer' | 'refer' | 'decline';

export interface RecordedDecision {
  action: AnalystAction;
  offer?: CounterOffer;
  overrideReason?: string;
  comment?: string;
}

interface Option {
  id: string;
  action: AnalystAction;
  offer?: CounterOffer;
  title: string;
  detail: string;
}

const RECOMMENDED_ACTION: Record<Decision['recommendation'], AnalystAction> = {
  approve: 'approve_recommended',
  approve_with_changes: 'approve_counter_offer',
  refer: 'refer',
  decline: 'decline',
};

const BUTTON_LABEL: Record<AnalystAction, string> = {
  approve_recommended: 'Record approval',
  approve_counter_offer: 'Record approval',
  refer: 'Record referral',
  decline: 'Record decline',
};

const offerDetail = (amountPKR: number, tenureMonths: number) => `Rs ${amountPKR.toLocaleString()} over ${tenureMonths} months`;

export function buildDecisionOptions(decision: Decision): Option[] {
  const offers = decision.counterOffers.filter((o) => o.recommended || !isOverLimit(o.resultingDbr));
  const recommended = offers.find((o) => o.recommended);
  const options: Option[] = [];

  if (recommended) {
    options.push({
      id: `offer-${recommended.id}`,
      action: decision.recommendation === 'approve' ? 'approve_recommended' : 'approve_counter_offer',
      offer: recommended,
      title: 'Approve offer',
      detail: offerDetail(recommended.amountPKR, recommended.tenureMonths),
    });
    for (const o of offers.filter((x) => !x.recommended)) {
      options.push({
        id: `offer-${o.id}`,
        action: 'approve_counter_offer',
        offer: o,
        title: o.tenureMonths > recommended.tenureMonths ? 'Approve longer tenure' : 'Approve alternative',
        detail: offerDetail(o.amountPKR, o.tenureMonths),
      });
    }
  } else if (decision.recommendation !== 'decline') {
    options.push({
      id: 'approve',
      action: 'approve_recommended',
      title: 'Approve',
      detail: offerDetail(decision.recommendedAmountPKR, decision.tenureMonths),
    });
  }

  options.push({ id: 'refer', action: 'refer', title: 'Refer to credit committee', detail: 'Escalate with notes' });
  options.push({ id: 'decline', action: 'decline', title: 'Decline', detail: 'Reason required' });
  return options;
}

export function RecordDecisionPanel({
  decision,
  onRecord,
}: {
  decision: Decision;
  onRecord: (result: RecordedDecision) => void;
}) {
  const options = buildDecisionOptions(decision);
  // Start on the recommended offer when there is one; otherwise on the option that
  // matches what the system recommended (so a decline starts on Decline), else the first.
  const [selectedId, setSelectedId] = useState(
    (options.find((o) => o.offer?.recommended) ?? options.find((o) => o.action === RECOMMENDED_ACTION[decision.recommendation]) ?? options[0]).id,
  );
  const [touched, setTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);

  const decidedMeta = getDecidedMeta(decision);
  if (decision.decidedAt && decidedMeta) {
    const meta = decidedMeta;
    return (
      <DecisionCard id="section-record" title="Record decision" size="md">
        <p className="text-body text-text">
          {/* A name like "Aisha K." already ends the sentence. */}
          {meta.label} by {decision.decidedBy}
          {decision.decidedBy?.endsWith('.') ? '' : '.'}
        </p>
        <p className="text-caption text-text-tertiary">
          Recorded {new Date(decision.decidedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.
        </p>
      </DecisionCard>
    );
  }

  const selected = options.find((o) => o.id === selectedId) ?? options[0];
  const overrides = selected.action !== RECOMMENDED_ACTION[decision.recommendation];
  const needsReason = selected.action === 'decline' || overrides;
  const showReason = needsReason && (touched || attempted);
  const reasonMissing = needsReason && reason.trim() === '';

  function handleSubmit() {
    setAttempted(true);
    if (reasonMissing) return;
    setConfirming(true);
  }

  function handleConfirm() {
    onRecord({
      action: selected.action,
      offer: selected.offer,
      overrideReason: needsReason ? reason.trim() : undefined,
      comment: note.trim() || undefined,
    });
    setConfirming(false);
  }

  return (
    <DecisionCard id="section-record" title="Record decision" size="md" className="gap-3.5">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Decision</legend>
        {options.map((o) => {
          const checked = o.id === selected.id;
          return (
            <label
              key={o.id}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent',
                checked ? 'border-accent bg-accent-subtle' : 'border-border bg-surface',
              )}
            >
              <input
                type="radio"
                name="decision"
                value={o.id}
                checked={checked}
                onChange={() => {
                  setSelectedId(o.id);
                  setTouched(true);
                }}
                className="mt-1 accent-accent"
              />
              <span className="flex flex-col">
                <span className="text-body-strong font-medium text-text">{o.title}</span>
                <span className="text-caption text-text-tertiary">{o.detail}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      {showReason && (
        <label className="flex flex-col gap-1.5 text-body-strong font-medium text-text">
          {selected.action === 'decline' ? 'Reason for declining' : 'Why this differs from the recommendation'}
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={attempted && reasonMissing}
            className="resize-none rounded-md border border-border-strong bg-surface px-3 py-2.5 text-body font-normal text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          />
          {attempted && reasonMissing && <span className="text-caption font-normal text-danger">Enter a reason to continue.</span>}
        </label>
      )}

      <label className="flex flex-col gap-1.5 text-body-strong font-medium text-text">
        Note for the file
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="resize-none rounded-md border border-border-strong bg-surface px-3 py-2.5 text-body font-normal text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
        />
      </label>

      <Button type="button" className="h-10 w-full justify-center" onClick={handleSubmit}>
        {BUTTON_LABEL[selected.action]}
      </Button>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record this decision?</DialogTitle>
            <DialogDescription>
              {selected.title}: {selected.detail}. {overrides ? 'This differs from the system recommendation. ' : ''}
              Once recorded, the case leaves the review queue.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleConfirm}>
              {BUTTON_LABEL[selected.action]}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DecisionCard>
  );
}
