// apps/gallio-web/components/case/AnalystActionPanel.tsx — brief §7.4 #10.
// Sticky at the bottom of the Decision tab. An action that differs from the
// system's recommendation requires an override reason + a >=20-character
// comment. Confirms via a Dialog; on success, the caller updates the case
// (status, checklist, audit) — this component only decides what was chosen,
// it doesn't own case state.
'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/Surface';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { CounterOffer, Decision } from '@/lib/types/case';

export type AnalystAction = 'approve_recommended' | 'approve_counter_offer' | 'refer' | 'decline';

const OVERRIDE_REASONS = ['Additional documents provided', 'Relationship value', 'Policy exception approved', 'Data error', 'Other'];

const ACTION_LABEL: Record<AnalystAction, string> = {
  approve_recommended: 'Approve as recommended',
  approve_counter_offer: 'Approve a counter-offer',
  refer: 'Refer to credit committee',
  decline: 'Decline',
};

const RECORD_LABEL: Record<AnalystAction, string> = {
  approve_recommended: 'Record approval',
  approve_counter_offer: 'Record approval',
  refer: 'Record referral',
  decline: 'Record decline',
};

// Success toasts use the same verb as the button (brief §8: "toasts use the
// same verb as the button — 'Record approval' -> 'Approval recorded'").
const RECORDED_LABEL: Record<AnalystAction, string> = {
  approve_recommended: 'Approval recorded',
  approve_counter_offer: 'Approval recorded',
  refer: 'Referral recorded',
  decline: 'Decline recorded',
};

const RECOMMENDATION_LABEL: Record<Decision['recommendation'], string> = {
  approve: 'Approve',
  approve_with_changes: 'Approve with changes',
  refer: 'Refer',
  decline: 'Decline',
};

function impliesRecommendation(action: AnalystAction): Decision['recommendation'] {
  if (action === 'approve_recommended') return 'approve';
  if (action === 'approve_counter_offer') return 'approve_with_changes';
  if (action === 'refer') return 'refer';
  return 'decline';
}

export function AnalystActionPanel({
  decision,
  onRecord,
}: {
  decision: Decision;
  onRecord: (result: { action: AnalystAction; offer?: CounterOffer; overrideReason?: string; comment?: string }) => void;
}) {
  const [action, setAction] = useState<AnalystAction | null>(null);
  const [offerId, setOfferId] = useState<string | null>(decision.counterOffers.find((o) => o.recommended)?.id ?? null);
  const [overrideReason, setOverrideReason] = useState('');
  const [comment, setComment] = useState('');
  const [confirming, setConfirming] = useState(false);

  const isOverride = action !== null && impliesRecommendation(action) !== decision.recommendation;
  const commentValid = comment.trim().length >= 20;
  const canSubmit = action !== null && (!isOverride || (overrideReason !== '' && commentValid));

  function handleConfirm() {
    if (!action) return;
    const offer = action === 'approve_counter_offer' ? decision.counterOffers.find((o) => o.id === offerId) : undefined;
    onRecord({ action, offer, overrideReason: isOverride ? overrideReason : undefined, comment: isOverride ? comment : undefined });
    toast.success(RECORDED_LABEL[action]);
    setConfirming(false);
  }

  return (
    <Panel className="sticky bottom-0 flex flex-col gap-4 border-t-2 border-t-accent p-5 shadow-float">
      <h3 className="text-title-sm font-semibold text-text">Analyst decision</h3>

      <RadioGroup value={action ?? undefined} onValueChange={(v) => setAction(v as AnalystAction)} className="gap-3">
        {(['approve_recommended', 'approve_counter_offer', 'refer', 'decline'] as AnalystAction[])
          .filter((a) => a !== 'approve_counter_offer' || decision.counterOffers.length > 0)
          .map((a) => (
            <label key={a} className="flex items-center gap-2 text-body text-text">
              <RadioGroupItem value={a} />
              {ACTION_LABEL[a]}
            </label>
          ))}
      </RadioGroup>

      {action === 'approve_counter_offer' && decision.counterOffers.length > 0 && (
        <div className="ml-6 flex flex-wrap gap-2">
          {decision.counterOffers.map((o) => (
            <button
              key={o.id}
              onClick={() => setOfferId(o.id)}
              className={`rounded-md border px-2.5 py-1.5 text-caption font-medium ${
                offerId === o.id ? 'border-accent bg-accent-subtle text-accent-text' : 'border-border text-text-tertiary'
              }`}
            >
              Rs {o.amountPKR.toLocaleString()} / {o.tenureMonths}mo
            </button>
          ))}
        </div>
      )}

      {isOverride && (
        <div className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning-bg p-3">
          <p className="text-caption font-medium text-text">
            This differs from the system's recommendation ({RECOMMENDATION_LABEL[decision.recommendation]}) — an override
            reason and comment are required.
          </p>
          <select
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            className="rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-body text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <option value="">Select an override reason</option>
            {OVERRIDE_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Explain why (minimum 20 characters)"
            rows={3}
          />
          {!commentValid && comment.length > 0 && (
            <p className="text-caption text-danger">{20 - comment.trim().length} more characters needed.</p>
          )}
        </div>
      )}

      <Button className="w-fit justify-center" disabled={!canSubmit} onClick={() => setConfirming(true)}>
        {action ? RECORD_LABEL[action] : 'Record decision'}
      </Button>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm {action ? RECORD_LABEL[action].toLowerCase() : ''}</DialogTitle>
            <DialogDescription>
              {action === 'approve_counter_offer' && offerId
                ? `Approve at Rs ${decision.counterOffers.find((o) => o.id === offerId)?.amountPKR.toLocaleString()} over ${
                    decision.counterOffers.find((o) => o.id === offerId)?.tenureMonths
                  } months.`
                : action === 'approve_recommended'
                  ? `Approve at the requested amount, Rs ${decision.recommendedAmountPKR.toLocaleString()}.`
                  : action === 'refer'
                    ? 'Refer this case to the credit committee for further review.'
                    : 'Decline this application.'}
              {isOverride && overrideReason && <> Override reason: {overrideReason}.</>}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button onClick={handleConfirm}>{action ? RECORD_LABEL[action] : 'Confirm'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
