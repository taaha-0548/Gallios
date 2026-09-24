// apps/gallio-web/hooks/useConsent.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createConsent, findLatestConsent, getConsent, revokeConsent, type ConsentView } from '@/lib/consents';

// Runs once per (customerId, institutionId, domain) to rehydrate a consentId
// the caller lost track of client-side — e.g. after a page refresh. Disabled
// once a consentId is already known, since that's the authoritative source
// from then on (useConsent's own polling takes over).
export function useLatestConsent(
  partnerToken: string,
  customerId: string,
  institutionId: string,
  domain: string,
  enabled: boolean,
) {
  return useQuery<ConsentView | null>({
    queryKey: ['latestConsent', customerId, institutionId, domain],
    queryFn: () => findLatestConsent(partnerToken, customerId, institutionId, domain),
    enabled: enabled && Boolean(partnerToken) && Boolean(customerId) && Boolean(institutionId),
    staleTime: Infinity,
    retry: false,
  });
}

export function useConsent(partnerToken: string, consentId: string | undefined) {
  return useQuery<ConsentView>({
    queryKey: ['consent', consentId],
    queryFn: () => getConsent(partnerToken, consentId as string),
    enabled: Boolean(consentId),
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 4000 : false),
    refetchIntervalInBackground: false,
  });
}

export function useCreateConsent(partnerToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      customerId: string;
      institutionId: string;
      domain: 'banking';
      useCase: string;
      scopes: string[];
      purpose: string;
    }) => createConsent(partnerToken, input),
    onSuccess: (data) => {
      queryClient.setQueryData(['consent', data.consentId], {
        consentId: data.consentId,
        status: data.status,
        pendingExpiresAt: data.expiresAt,
      });
    },
  });
}

export function useRevokeConsent(partnerToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (consentId: string) => revokeConsent(partnerToken, consentId),
    onSuccess: (data) => {
      queryClient.setQueryData(['consent', data.consentId], data);
    },
  });
}
