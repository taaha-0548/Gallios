// apps/gallio-web/lib/adapters/consents.ts
// Maps the real consent API's ConsentView (lib/consents.ts — already live,
// not mocked) into the ConsentRecord view model (lib/types/case.ts). This
// adapter can run against live data for every case, mock or not, since
// consent is a real, already-working part of the backend.
import type { ConsentView } from '@/lib/consents';
import { getConsentDisplayState } from '@/lib/consents';
import type { ConsentRecord, ConsentRecordStatus } from '@/lib/types/case';
import { INSTITUTIONS_REGISTRY } from '@/lib/registry';

const STATUS_MAP: Record<ReturnType<typeof getConsentDisplayState>, ConsentRecordStatus> = {
  not_connected: 'pending',
  pending: 'pending',
  pending_expired: 'expired',
  granted: 'granted',
  receipt_expired: 'expired',
  denied: 'denied',
  revoked: 'revoked',
};

export function consentViewToRecord(consent: ConsentView): ConsentRecord {
  const institution = INSTITUTIONS_REGISTRY.find((i) => i.id === consent.institutionId);
  return {
    id: consent.consentId,
    institutionName: institution?.name ?? consent.institutionId,
    institutionId: consent.institutionId,
    domain: consent.domain,
    status: STATUS_MAP[getConsentDisplayState(consent)],
    grantedAt: consent.status === 'granted' ? consent.updatedAt : null,
    expiresAt: consent.status === 'pending' ? consent.pendingExpiresAt : null,
  };
}
