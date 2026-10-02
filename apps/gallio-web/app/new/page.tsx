// apps/gallio-web/app/new/page.tsx — the intake flow (brief §7.5). Replaces
// the old single-page product-picker form entirely.
//
// Honesty boundary (see lib/intake/types.ts's module comment and
// REDESIGN_NOTES.md, open since Phase 1): field names/groupings are a
// generic, reasonable personal-loan structure, not ABL's real Personal
// Finance form. What's real regardless: validate-on-blur, autosave (to
// sessionStorage — there is no backend endpoint to autosave a draft
// application to; see lib/dataSource.ts's module comment for the same
// "no backend Cases table" boundary this hits again here), the live
// consistency checks, the tenure-vs-segment policy gating, and the
// consent step, which wires into the real, already-working consent API
// (lib/consents.ts / hooks/useConsent.ts) — not mocked.
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle as AlertTriangleIcon } from 'lucide-react';
import { PageHeader, PageContainer } from '@/components/PageHeader';
import { IntakeProgressRail } from '@/components/intake/IntakeProgressRail';
import { IntakeSummaryCard } from '@/components/intake/IntakeSummaryCard';
import { TextField, NumberField, SelectField, SegmentedControl } from '@/components/intake/fields';
import { Callout } from '@/components/Callout';
import { Panel } from '@/components/Surface';
import { Button } from '@/components/ui/button';
import { CheckboxField } from '@/components/intake/CheckboxField';
import { INSTITUTIONS_REGISTRY } from '@/lib/registry';
import { useCreateConsent, useConsent } from '@/hooks/useConsent';
import { fetchJwtToken } from '@/lib/api';
import { DEFAULT_INTAKE_FORM, type IntakeFormState } from '@/lib/intake/types';
import { validateStep, getConsistencyWarnings, netMonthlyIncome, type StepErrors } from '@/lib/intake/validation';
import { TENURE_OPTIONS_MONTHS, maxTenureForSegment } from '@/lib/policy';

const STEPS = [
  { step: 1, label: 'Applicant & segment' },
  { step: 2, label: 'Residence' },
  { step: 3, label: 'Employment' },
  { step: 4, label: 'Income' },
  { step: 5, label: 'Existing exposure' },
  { step: 6, label: 'Financing request' },
  { step: 7, label: 'Bank accounts & consent' },
  { step: 8, label: 'Documents' },
  { step: 9, label: 'Review & submit' },
];

const AUTOSAVE_KEY = 'gallio.intakeDraft';

export default function NewApplicationPage() {
  const router = useRouter();
  const [form, setForm] = useState<IntakeFormState>(DEFAULT_INTAKE_FORM);
  const [currentStep, setCurrentStep] = useState(1);
  const [stepErrors, setStepErrors] = useState<Record<number, StepErrors>>({});
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());
  const [lastSaved, setLastSaved] = useState<string | null>(null);

  function patch(fields: Partial<IntakeFormState>) {
    setForm((prev) => ({ ...prev, ...fields }));
  }

  function runValidation(step: number) {
    const errors = validateStep(step, form);
    setStepErrors((prev) => ({ ...prev, [step]: errors }));
    if (Object.keys(errors).length === 0) {
      setCompletedSteps((prev) => new Set(prev).add(step));
    }
    return errors;
  }

  function saveDraft() {
    try {
      sessionStorage.setItem(AUTOSAVE_KEY, JSON.stringify(form));
      setLastSaved(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    } catch {
      // sessionStorage can throw in private-browsing contexts — autosave
      // failing silently is acceptable here (brief gives no error copy for
      // this case, and the form state itself isn't lost mid-session).
    }
  }

  // Autosave every 10 seconds and on step change (brief §7.5).
  useEffect(() => {
    const interval = setInterval(saveDraft, 10000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);
  useEffect(() => {
    saveDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep]);

  const consistencyWarnings = useMemo(() => getConsistencyWarnings(form), [form]);
  const stepsWithErrors = new Set(Object.entries(stepErrors).filter(([, e]) => Object.keys(e).length > 0).map(([s]) => Number(s)));
  const completenessPct = Math.round((completedSteps.size / STEPS.length) * 100);

  function goToStep(step: number) {
    runValidation(currentStep);
    setCurrentStep(step);
  }

  function handleNext() {
    const errors = runValidation(currentStep);
    if (Object.keys(errors).length > 0) return;
    if (currentStep < STEPS.length) setCurrentStep(currentStep + 1);
  }

  function handleSubmit() {
    const errors = runValidation(9);
    if (Object.keys(errors).length > 0) return;
    try {
      sessionStorage.removeItem(AUTOSAVE_KEY);
    } catch {
      // Same non-fatal autosave-storage note as saveDraft above.
    }
    router.push('/applications');
  }

  return (
    <PageContainer className="max-w-none">
      <PageHeader
        title="New application"
        subtitle="Personal Finance"
        actions={lastSaved ? <span className="text-caption text-text-tertiary">Saved {lastSaved}</span> : undefined}
      />

      <div className="flex flex-col items-start gap-6 lg:flex-row">
        <IntakeProgressRail
          steps={STEPS}
          currentStep={currentStep}
          stepsWithErrors={stepsWithErrors}
          completedSteps={completedSteps}
          onSelectStep={goToStep}
        />

        <Panel className="flex w-full max-w-[720px] flex-col gap-5 p-4 sm:p-6">
          {consistencyWarnings
            .filter((w) => w.step === currentStep)
            .map((w, i) => (
              <Callout key={i} tone="warning" icon={AlertTriangleIcon} title="Check this before continuing" description={w.message} />
            ))}

          {currentStep === 1 && <StepApplicant form={form} patch={patch} errors={stepErrors[1] ?? {}} />}
          {currentStep === 2 && <StepResidence form={form} patch={patch} errors={stepErrors[2] ?? {}} />}
          {currentStep === 3 && <StepEmployment form={form} patch={patch} errors={stepErrors[3] ?? {}} />}
          {currentStep === 4 && <StepIncome form={form} patch={patch} errors={stepErrors[4] ?? {}} />}
          {currentStep === 5 && <StepExposure form={form} patch={patch} />}
          {currentStep === 6 && <StepFinancing form={form} patch={patch} errors={stepErrors[6] ?? {}} />}
          {currentStep === 7 && <StepConsent form={form} patch={patch} />}
          {currentStep === 8 && <StepDocuments form={form} patch={patch} />}
          {currentStep === 9 && <StepReview form={form} onEditStep={goToStep} errors={stepErrors[9] ?? {}} patch={patch} />}

          <div className="mt-2 flex items-center justify-between border-t border-border pt-4">
            <Button variant="secondary" disabled={currentStep === 1} onClick={() => setCurrentStep((s) => s - 1)}>
              Back
            </Button>
            {currentStep < STEPS.length ? (
              <Button onClick={handleNext}>Continue</Button>
            ) : (
              <Button onClick={handleSubmit}>Submit application</Button>
            )}
          </div>
        </Panel>

        <IntakeSummaryCard form={form} completenessPct={completenessPct} />
      </div>
    </PageContainer>
  );
}

function StepApplicant({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Applicant & segment</h2>
      <SelectField
        label="Segment"
        urdu="کسٹمر کی قسم"
        value={form.segment}
        onChange={(v) => patch({ segment: v as IntakeFormState['segment'] })}
        options={[
          { value: 'new_to_bank', label: 'New-to-bank' },
          { value: 'cross_sell', label: 'Cross-sell' },
          { value: 'corporate', label: 'Corporate' },
          { value: 'hnw', label: 'HNW' },
        ]}
      />
      <TextField label="Full name" urdu="پورا نام" value={form.fullName} onChange={(v) => patch({ fullName: v })} error={errors.fullName} />
      <TextField label="CNIC" urdu="شناختی کارڈ نمبر" value={form.cnic} onChange={(v) => patch({ cnic: v })} placeholder="99901-1234567-1" error={errors.cnic} />
      <TextField label="Date of birth" urdu="تاریخ پیدائش" type="date" value={form.dateOfBirth} onChange={(v) => patch({ dateOfBirth: v })} error={errors.dateOfBirth} />
      <TextField label="Mobile number" urdu="موبائل نمبر" value={form.phone} onChange={(v) => patch({ phone: v })} placeholder="0390-1234567" error={errors.phone} />
      <TextField label="Email" urdu="ای میل" type="email" value={form.email} onChange={(v) => patch({ email: v })} />
    </div>
  );
}

function StepResidence({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Residence</h2>
      <TextField label="Current address" urdu="موجودہ پتہ" value={form.currentAddress} onChange={(v) => patch({ currentAddress: v })} error={errors.currentAddress} />
      <CheckboxField label="Permanent address same as current" checked={form.sameAsCurrent} onChange={(v) => patch({ sameAsCurrent: v })} />
      {!form.sameAsCurrent && (
        <TextField label="Permanent address" urdu="مستقل پتہ" value={form.permanentAddress} onChange={(v) => patch({ permanentAddress: v })} />
      )}
      <SelectField
        label="Residential status"
        urdu="رہائشی حیثیت"
        value={form.residentialStatus}
        onChange={(v) => patch({ residentialStatus: v as IntakeFormState['residentialStatus'] })}
        options={[
          { value: 'owned', label: 'Owned' },
          { value: 'rented', label: 'Rented' },
          { value: 'family', label: 'Living with family' },
        ]}
      />
      {form.residentialStatus === 'rented' && (
        <NumberField label="Monthly rent" urdu="ماہانہ کرایہ" value={form.monthlyRentPKR} onChange={(v) => patch({ monthlyRentPKR: v })} error={errors.monthlyRentPKR} />
      )}
      <NumberField label="Length of residence (years)" urdu="رہائش کی مدت (سال)" prefix="" value={form.lengthOfResidenceYears} onChange={(v) => patch({ lengthOfResidenceYears: v })} />
    </div>
  );
}

function StepEmployment({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  const shortTenure =
    form.employmentStartDate && (Date.now() - new Date(form.employmentStartDate).getTime()) / (1000 * 60 * 60 * 24 * 30) < 6;
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Employment</h2>
      <div>
        <label className="mb-1.5 block text-body-strong font-medium text-text">Employment type</label>
        <SegmentedControl
          value={form.employmentType}
          onChange={(v) => patch({ employmentType: v })}
          options={[
            { value: 'salaried', label: 'Salaried' },
            { value: 'self_employed', label: 'Self-employed' },
          ]}
        />
      </div>
      <TextField
        label={form.employmentType === 'salaried' ? 'Employer name' : 'Business name'}
        urdu="ادارے کا نام"
        value={form.employerName}
        onChange={(v) => patch({ employerName: v })}
        error={errors.employerName}
      />
      <TextField label="Designation" urdu="عہدہ" value={form.designation} onChange={(v) => patch({ designation: v })} />
      <TextField
        label="Employment start date"
        urdu="ملازمت شروع ہونے کی تاریخ"
        type="date"
        value={form.employmentStartDate}
        onChange={(v) => patch({ employmentStartDate: v })}
        error={errors.employmentStartDate}
      />
      {shortTenure && (
        <TextField label="Previous employer" urdu="سابقہ ادارہ" value={form.previousEmployerName} onChange={(v) => patch({ previousEmployerName: v })} />
      )}
    </div>
  );
}

function StepIncome({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Income</h2>
      <NumberField label="Gross monthly income" urdu="مجموعی ماہانہ آمدنی" value={form.grossMonthlyIncomePKR} onChange={(v) => patch({ grossMonthlyIncomePKR: v })} error={errors.grossMonthlyIncomePKR} />
      <NumberField label="Monthly deductions" urdu="ماہانہ کٹوتیاں" value={form.monthlyDeductionsPKR} onChange={(v) => patch({ monthlyDeductionsPKR: v })} error={errors.monthlyDeductionsPKR} />
      <FieldReadOnly label="Net monthly income (auto-calculated)" value={`Rs ${netMonthlyIncome(form).toLocaleString()}`} />
      <NumberField label="Other income" urdu="دیگر آمدنی" value={form.otherIncomePKR} onChange={(v) => patch({ otherIncomePKR: v })} />
      {form.otherIncomePKR > 0 && (
        <TextField label="Other income source" urdu="دیگر آمدنی کا ذریعہ" value={form.otherIncomeSource} onChange={(v) => patch({ otherIncomeSource: v })} />
      )}
      <TextField label="NTN (optional)" urdu="این ٹی این" value={form.ntn} onChange={(v) => patch({ ntn: v })} />
    </div>
  );
}

function FieldReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-body-strong font-medium text-text">{label}</label>
      <div className="flex h-10 items-center rounded-md border border-border bg-surface-muted px-3 text-body text-text">{value}</div>
    </div>
  );
}

function StepExposure({ form, patch }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void }) {
  function addRow() {
    patch({ existingFacilities: [...form.existingFacilities, { lenderName: '', facilityType: 'Credit card', outstandingPKR: 0, monthlyInstalmentPKR: 0 }] });
  }
  function updateRow(i: number, patchRow: Partial<IntakeFormState['existingFacilities'][number]>) {
    patch({ existingFacilities: form.existingFacilities.map((r, idx) => (idx === i ? { ...r, ...patchRow } : r)) });
  }
  function removeRow(i: number) {
    patch({ existingFacilities: form.existingFacilities.filter((_, idx) => idx !== i) });
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Existing exposure</h2>
      <p className="text-caption text-text-tertiary">List every existing credit card, loan or other facility. Leave empty if none.</p>
      {form.existingFacilities.map((row, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] items-end gap-2 rounded-md border border-border p-3">
          <TextField label="Lender" value={row.lenderName} onChange={(v) => updateRow(i, { lenderName: v })} />
          <SelectField
            label="Type"
            value={row.facilityType}
            onChange={(v) => updateRow(i, { facilityType: v })}
            options={[
              { value: 'Credit card', label: 'Credit card' },
              { value: 'Personal loan', label: 'Personal loan' },
              { value: 'Auto loan', label: 'Auto loan' },
              { value: 'Other', label: 'Other' },
            ]}
          />
          <NumberField label="Outstanding" value={row.outstandingPKR} onChange={(v) => updateRow(i, { outstandingPKR: v })} />
          <NumberField label="Instalment" value={row.monthlyInstalmentPKR} onChange={(v) => updateRow(i, { monthlyInstalmentPKR: v })} />
          <Button variant="ghost" size="sm" onClick={() => removeRow(i)}>
            Remove
          </Button>
        </div>
      ))}
      <Button variant="secondary" size="sm" className="w-fit" onClick={addRow}>
        + Add facility
      </Button>
    </div>
  );
}

function StepFinancing({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  const maxTenure = maxTenureForSegment(form.segment);
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Financing request</h2>
      <NumberField label="Requested amount" urdu="درخواست کردہ رقم" value={form.requestedAmountPKR} onChange={(v) => patch({ requestedAmountPKR: v })} error={errors.requestedAmountPKR} />
      <div>
        <label className="mb-1.5 block text-body-strong font-medium text-text">Tenure</label>
        <SegmentedControl
          value={form.tenureMonths}
          onChange={(v) => patch({ tenureMonths: v })}
          options={TENURE_OPTIONS_MONTHS.map((m) => ({
            value: m,
            label: `${m} mo`,
            disabled: m > maxTenure,
            disabledReason: m > maxTenure ? `Not available for this segment (maximum ${maxTenure} months).` : undefined,
          }))}
        />
        {form.tenureMonths > maxTenure && (
          <p className="mt-1 text-caption text-warning">Maximum tenure for this segment is {maxTenure} months.</p>
        )}
      </div>
      <TextField label="Purpose of financing" urdu="مقصد" value={form.purpose} onChange={(v) => patch({ purpose: v })} error={errors.purpose} />
      <div>
        <label className="mb-1.5 block text-body-strong font-medium text-text">Pricing</label>
        <SegmentedControl
          value={form.pricingType}
          onChange={(v) => patch({ pricingType: v })}
          options={[
            { value: 'fixed', label: 'Fixed' },
            { value: 'floating', label: 'Floating' },
          ]}
        />
      </div>
      <SelectField
        label="Repayment mode"
        urdu="ادائیگی کا طریقہ"
        value={form.repaymentMode}
        onChange={(v) => patch({ repaymentMode: v as IntakeFormState['repaymentMode'] })}
        options={[
          { value: 'direct_debit', label: 'Direct debit' },
          { value: 'salary_deduction', label: 'Salary deduction' },
        ]}
      />
    </div>
  );
}

function StepConsent({ form, patch }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void }) {
  const [partnerToken, setPartnerToken] = useState<string | null>(null);
  useEffect(() => {
    fetchJwtToken().then(setPartnerToken).catch(() => setPartnerToken(null));
  }, []);
  const banks = INSTITUTIONS_REGISTRY.filter((i) => i.domain === 'banking');

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Bank accounts & consent</h2>
      <CheckboxField label="Applicant has an existing ABL relationship" checked={form.hasAblRelationship} onChange={(v) => patch({ hasAblRelationship: v })} />
      {form.hasAblRelationship && (
        <TextField label="ABL account number" value={form.ablAccountNumber} onChange={(v) => patch({ ablAccountNumber: v })} />
      )}
      <p className="text-body-strong font-medium text-text">Other bank accounts</p>
      <p className="text-caption text-text-tertiary">
        Select every bank the applicant holds an account with, then request consent. This is the real, working consent flow -
        not mocked.
      </p>
      <div className="flex flex-col gap-2">
        {banks.map((bank) => (
          <ConsentRow
            key={bank.id}
            institutionId={bank.id}
            institutionName={bank.name}
            customerId={form.cnic || 'pending-cnic'}
            partnerToken={partnerToken}
            selected={form.consentInstitutionIds.includes(bank.id)}
            onToggleSelected={(selected) =>
              patch({
                consentInstitutionIds: selected
                  ? [...form.consentInstitutionIds, bank.id]
                  : form.consentInstitutionIds.filter((id) => id !== bank.id),
              })
            }
          />
        ))}
      </div>
    </div>
  );
}

function ConsentRow({
  institutionId,
  institutionName,
  customerId,
  partnerToken,
  selected,
  onToggleSelected,
}: {
  institutionId: string;
  institutionName: string;
  customerId: string;
  partnerToken: string | null;
  selected: boolean;
  onToggleSelected: (v: boolean) => void;
}) {
  const [consentId, setConsentId] = useState<string | null>(null);
  const createConsent = useCreateConsent(partnerToken ?? '');
  const { data: consent } = useConsent(partnerToken ?? '', consentId ?? undefined);

  return (
    <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
      <label className="flex items-center gap-2 text-body text-text">
        <input type="checkbox" checked={selected} onChange={(e) => onToggleSelected(e.target.checked)} className="h-3.5 w-3.5 accent-accent" />
        {institutionName}
      </label>
      {selected && (
        <div className="flex items-center gap-2">
          {consent && <span className="text-caption capitalize text-text-tertiary">{consent.status}</span>}
          {consent?.status === 'pending' && consent.authorizeUrl && (
            <a
              href={consent.authorizeUrl}
              target="_blank"
              rel="noreferrer"
              className="text-caption font-medium text-accent-text hover:underline"
            >
              Open bank page (code 000000)
            </a>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={!partnerToken || createConsent.isPending || Boolean(consentId)}
            onClick={() =>
              createConsent.mutate(
                { customerId, institutionId, domain: 'banking', useCase: 'bnpl', scopes: ['accounts', 'transactions'], purpose: 'Personal Finance application' },
                { onSuccess: (data) => setConsentId(data.consentId) },
              )
            }
          >
            {consentId ? 'Requested' : 'Send consent request'}
          </Button>
        </div>
      )}
    </div>
  );
}

function StepDocuments({ form, patch }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void }) {
  function handleFile(name: string, file: File | null) {
    patch({ documents: form.documents.map((d) => (d.name === name ? { ...d, fileName: file?.name ?? null } : d)) });
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Documents</h2>
      {form.documents.map((doc) => (
        <div key={doc.name}>
          <label className="mb-1.5 block text-body-strong font-medium text-text">{doc.name}</label>
          <label className="flex h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border-strong text-caption text-text-tertiary hover:border-accent">
            {doc.fileName ? (
              <span className="text-text">{doc.fileName}</span>
            ) : (
              <span>Drop a file here or click to upload (PDF/JPG/PNG, max 5MB)</span>
            )}
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => handleFile(doc.name, e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      ))}
    </div>
  );
}

function StepReview({
  form,
  onEditStep,
  errors,
  patch,
}: {
  form: IntakeFormState;
  onEditStep: (step: number) => void;
  errors: StepErrors;
  patch: (f: Partial<IntakeFormState>) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Review & submit</h2>
      {STEPS.slice(0, 8).map((s) => (
        <div key={s.step} className="flex items-center justify-between border-b border-border py-2">
          <span className="text-body text-text-secondary">{s.label}</span>
          <button onClick={() => onEditStep(s.step)} className="text-caption font-medium text-accent-text hover:underline">
            Edit
          </button>
        </div>
      ))}
      <div className="mt-2 flex flex-col gap-2">
        <CheckboxField
          label="I confirm the information provided is accurate"
          checked={form.declarationInfoAccurate}
          onChange={(v) => patch({ declarationInfoAccurate: v })}
        />
        {errors.declarationInfoAccurate && <p className="text-caption text-danger">{errors.declarationInfoAccurate}</p>}
        <CheckboxField
          label="I consent to ABL sharing this data as required for processing"
          checked={form.declarationConsentToShare}
          onChange={(v) => patch({ declarationConsentToShare: v })}
        />
        {errors.declarationConsentToShare && <p className="text-caption text-danger">{errors.declarationConsentToShare}</p>}
      </div>
    </div>
  );
}
