// apps/gallio-web/components/VerifyBadge.tsx
// Green "Verified on-chain" / amber "Pending anchor" / red "Mismatch" (SPEC 6.2).
import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { VERIFY_LABEL, verifyTone, type VerifyResult } from '@/lib/audit';
import { StatusPill } from './StatusPill';

export function VerifyBadge({ result }: { result: VerifyResult }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <StatusPill tone={verifyTone(result.status)} label={VERIFY_LABEL[result.status]} />
      {result.status === 'mismatch' && result.reason && (
        <span className="text-[10.5px] text-status-denied">{result.reason.replace(/_/g, ' ')}</span>
      )}
      {result.alert && (
        <span className="text-[10.5px] text-status-denied">
          Tamper alert {result.alert.status === 'raised' ? 'published on-chain' : result.alert.status.replace('_', ' ')}
        </span>
      )}
    </div>
  );
}

const CHECK_LABEL: Array<[keyof VerifyResult['checks'], string]> = [
  ['row_integrity', 'Row fields match row hash'],
  ['chain_link', 'Linked to previous row'],
  ['merkle_proof', 'In anchored Merkle batch'],
  ['onchain', 'Confirmed by AuditLedger contract'],
];

export function VerifyChecks({ result }: { result: VerifyResult }) {
  return (
    <ul className="flex flex-col gap-1 text-[11.5px]">
      {CHECK_LABEL.map(([key, label]) => {
        const v = result.checks[key];
        const Icon = v === true ? ShieldCheck : v === false ? ShieldAlert : ShieldQuestion;
        const tone = v === true ? 'text-status-granted' : v === false ? 'text-status-denied' : 'text-muted';
        return (
          <li key={key} className="flex items-center gap-1.5">
            <Icon size={13} className={tone} />
            <span className={v === null ? 'text-muted' : 'text-foreground'}>{label}</span>
            {v === null && <span className="text-muted">(not yet anchored)</span>}
          </li>
        );
      })}
    </ul>
  );
}
