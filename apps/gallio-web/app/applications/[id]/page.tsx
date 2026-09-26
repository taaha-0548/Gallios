// apps/gallio-web/app/applications/[id]/page.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import ScoringPlayground, {
  DEFAULT_CAR_LOAN_DETAILS,
  buildCarLoanExtras,
  type CarLoanDetailsFormState,
} from '@/components/ScoringPlayground';
import RiskDashboard from '@/components/RiskDashboard';
import { ConnectionsPanel } from '@/components/ConnectionsPanel';
import { StatusPill } from '@/components/StatusPill';
import { Group, Row } from '@/components/Surface';
import { Spinner } from '@/components/Spinner';
import { USE_CASE_REQUIREMENTS, INSTITUTIONS_REGISTRY, DOMAIN_CONFIGS } from '@/lib/registry';
import { fetchJwtToken, executeScoring, type ScoringResponse } from '@/lib/api';
import { Button } from '@/components/ui/button';

export default function CasePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const customerId = decodeURIComponent(params.id);

  const [useCase, setUseCase] = useState('car_loan');
  // Reactive to useCase — each product requires a different set of domains/institutions,
  // so this must recompute on switch rather than freeze at whatever useCase was on mount.
  const connections = useMemo(() => {
    const requiredDomains = USE_CASE_REQUIREMENTS[useCase]?.domains || [];
    return requiredDomains
      .map((domain) => INSTITUTIONS_REGISTRY.find((i) => i.domain === domain))
      .filter((i): i is (typeof INSTITUTIONS_REGISTRY)[number] => Boolean(i))
      .map((i) => ({ domain: i.domain, institutionId: i.id }));
  }, [useCase]);
  const [consentIds, setConsentIds] = useState<Record<string, string>>({});
  const [bankingGranted, setBankingGranted] = useState(false);

  const [scoringResult, setScoringResult] = useState<ScoringResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pipelineStep, setPipelineStep] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestedAmount, setRequestedAmount] = useState(1100000);
  const [declaredIncome, setDeclaredIncome] = useState(190000);
  const [tenureMonths, setTenureMonths] = useState(12);
  const [carLoanDetails, setCarLoanDetails] = useState<CarLoanDetailsFormState>(DEFAULT_CAR_LOAN_DETAILS);
  const [partnerToken, setPartnerToken] = useState<string | null>(null);

  const requirement = USE_CASE_REQUIREMENTS[useCase];
  const hasBankingRequirement = (requirement?.domains || []).includes('banking');
  const canRunScoring = !hasBankingRequirement || bankingGranted;

  const caseStatus = scoringResult
    ? { tone: 'granted' as const, label: 'Scored' }
    : canRunScoring
      ? { tone: 'neutral' as const, label: 'Ready to score' }
      : { tone: 'pending' as const, label: 'Awaiting consent' };

  async function ensureToken(): Promise<string> {
    if (partnerToken) return partnerToken;
    const token = await fetchJwtToken();
    setPartnerToken(token);
    return token;
  }

  useEffect(() => {
    ensureToken().catch((err) => {
      setErrorMessage(err instanceof Error ? err.message : 'Could not initialize session.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isBootstrapping = partnerToken === null && !errorMessage;

  // A scored/declined result (and the pipeline's "Completed" state) belongs to the product
  // it was run for — switching products without clearing these left the previous product's
  // result and pipeline stuck on screen as if it applied to the newly-selected one too.
  function handleUseCaseChange(next: string) {
    setUseCase(next);
    setScoringResult(null);
    setPipelineStep(0);
    setErrorMessage(null);
  }

  async function handleExecuteScoring() {
    setIsLoading(true);
    setErrorMessage(null);
    setPipelineStep(1);
    try {
      const token = await ensureToken();
      setPipelineStep(4);
      const consents = Object.entries(consentIds).map(([institutionId, consentId]) => ({
        consentId,
        institutionId,
      }));
      const result = await executeScoring(
        token,
        useCase,
        customerId,
        connections,
        consents,
        {
          requestedAmountPKR: requestedAmount,
          declaredMonthlyIncomePKR: declaredIncome,
          requestedTenureMonths: tenureMonths,
        },
        useCase === 'car_loan' ? buildCarLoanExtras(carLoanDetails) : undefined
      );
      setPipelineStep(5);
      setScoringResult(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'An unexpected error occurred during risk scoring.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    // Full width, not the 1440px content column — this is a workspace page
    // (brief §4), not a list page. Padding matches PageContainer's 24px.
    <div className="flex flex-col gap-5 p-6">
      <div>
        <button
          onClick={() => router.push('/applications')}
          className="flex items-center gap-1.5 text-[11.5px] text-muted transition-colors hover:text-foreground"
        >
          <ArrowLeft size={13} />
          Applications
        </button>
        <div className="mt-2 flex items-center justify-between border-b border-border pb-3.5">
          <div>
            <h1 className="font-mono text-[17px] font-bold">{customerId}</h1>
            <p className="mt-0.5 text-[11px] text-muted">{requirement?.title}</p>
          </div>
          <StatusPill tone={caseStatus.tone} label={caseStatus.label} />
        </div>
      </div>

      {errorMessage && (
        <div className="rounded border border-status-denied/30 bg-status-denied/10 px-4 py-3 text-[13px] text-status-denied">
          {errorMessage}
        </div>
      )}

      {isBootstrapping ? (
        <div className="flex items-center justify-center gap-2 py-24 text-[12.5px] text-muted">
          <Spinner size={16} />
          Loading application...
        </div>
      ) : (
      <div className="grid grid-cols-[1fr_300px] items-start gap-5">
        <div className="flex flex-col gap-5">
          <ScoringPlayground
            useCase={useCase}
            onUseCaseChange={handleUseCaseChange}
            customerId={customerId}
            onCustomerIdChange={() => {}}
            connectionsCount={connections.length}
            isLoading={isLoading}
            pipelineStep={pipelineStep}
            requestedAmount={requestedAmount}
            declaredIncome={declaredIncome}
            tenureMonths={tenureMonths}
            onRequestedAmountChange={setRequestedAmount}
            onDeclaredIncomeChange={setDeclaredIncome}
            onTenureMonthsChange={setTenureMonths}
            carLoanDetails={carLoanDetails}
            onCarLoanDetailsChange={setCarLoanDetails}
          />

          <ConnectionsPanel
            partnerToken={partnerToken ?? ''}
            customerId={customerId}
            useCase={useCase}
            connections={connections}
            consentIds={consentIds}
            onAllBankingGranted={setBankingGranted}
            onConsentIdsChange={setConsentIds}
          />

          <Button
            onClick={handleExecuteScoring}
            disabled={!canRunScoring || isLoading}
            className="justify-center"
            title={canRunScoring ? undefined : 'Every required banking connection must be Granted before scoring can run.'}
          >
            {isLoading && <Spinner size={14} />}
            {isLoading ? 'Scoring...' : 'Run scoring'}
          </Button>

          <RiskDashboard data={scoringResult} useCase={useCase} />
        </div>

        <div className="flex flex-col gap-4">
          <Group title="Application summary">
            <dl className="flex flex-col gap-2.5 text-[12px]">
              <div className="flex items-center justify-between">
                <dt className="text-muted">Customer</dt>
                <dd className="font-mono text-foreground">{customerId}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted">Product</dt>
                <dd className="text-foreground">{requirement?.title}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted">Requested amount</dt>
                <dd className="font-mono text-foreground">
                  <span className="mr-1 text-[10px] font-normal text-muted">PKR</span>
                  {requestedAmount.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted">Declared income</dt>
                <dd className="font-mono text-foreground">
                  <span className="mr-1 text-[10px] font-normal text-muted">PKR</span>
                  {declaredIncome.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted">Tenure</dt>
                <dd className="font-mono text-foreground">{tenureMonths} mo</dd>
              </div>
            </dl>
          </Group>

          <Group title="Required domains">
            <div>
              {(requirement?.domains || []).map((domain) => (
                <Row key={domain} className="text-[12px]">
                  <span className="text-foreground">{DOMAIN_CONFIGS[domain]?.name ?? domain}</span>
                  {domain === 'banking' ? (
                    <span className="flex items-center gap-1 text-[10px] text-accent">
                      <ShieldCheck size={11} />
                      Consent
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted">Attested</span>
                  )}
                </Row>
              ))}
            </div>
          </Group>
        </div>
      </div>
      )}
    </div>
  );
}
