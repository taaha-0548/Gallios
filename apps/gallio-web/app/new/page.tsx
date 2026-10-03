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
import { useQueryClient } from '@tanstack/react-query';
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
import { createApplication } from '@/lib/applications';
import { PRODUCTS, customerIdFor, productInfo } from '@/lib/intake/products';
import { demoApplicantPatch } from '@/lib/intake/demo';
import { DEMO_APPLICANTS } from '@/lib/demoApplicants';
import { caseKeys } from '@/hooks/useCases';
import { DEFAULT_INTAKE_FORM, type IntakeFormState } from '@/lib/intake/types';
import type { BackendUseCase } from '@/lib/types/case';
import { validateStep, getConsistencyWarnings, netMonthlyIncome, STEP_REVIEW, type StepErrors } from '@/lib/intake/validation';
import { maxTenureForSegment } from '@/lib/policy';

const STEPS = [
  { step: 1, label: 'Loan product' },
  { step: 2, label: 'Applicant & segment' },
  { step: 3, label: 'Residence' },
  { step: 4, label: 'Employment' },
  { step: 5, label: 'Income' },
  { step: 6, label: 'Existing exposure' },
  { step: 7, label: 'Financing request' },
  { step: 8, label: 'Product details' },
  { step: 9, label: 'Bank accounts & consent' },
  { step: 10, label: 'Documents' },
  { step: 11, label: 'Review & submit' },
];

const AUTOSAVE_KEY = 'gallio.intakeDraft';

export default function NewApplicationPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<IntakeFormState>(DEFAULT_INTAKE_FORM);
  const [currentStep, setCurrentStep] = useState(1);
  const [stepErrors, setStepErrors] = useState<Record<number, StepErrors>>({});
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  function patch(fields: Partial<IntakeFormState>) {
    setForm((prev) => ({ ...prev, ...fields }));
  }

  /** Choosing a product also resets the request to something sensible for it (amount, tenure). */
  function chooseProduct(useCase: IntakeFormState['useCase']) {
    const product = productInfo(useCase);
    if (!product) return;
    setForm((prev) => ({
      ...prev,
      useCase,
      requestedAmountPKR: Math.min(Math.max(prev.requestedAmountPKR, product.minAmountPKR), product.maxAmountPKR),
      tenureMonths: product.tenureOptionsMonths.includes(prev.tenureMonths) ? prev.tenureMonths : product.tenureOptionsMonths[Math.min(1, product.tenureOptionsMonths.length - 1)],
      consentInstitutionIds: [],
    }));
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

  async function handleSubmit() {
    const errors = runValidation(STEP_REVIEW);
    if (Object.keys(errors).length > 0) return;
    // Every earlier step must be valid too: they can be skipped through the progress rail.
    for (const { step } of STEPS.slice(0, STEPS.length - 1)) {
      if (Object.keys(validateStep(step, form)).length > 0) {
        runValidation(step);
        setCurrentStep(step);
        setSubmitError(`Step ${step} (${STEPS[step - 1].label}) still needs attention.`);
        return;
      }
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createApplication(form);
      try {
        sessionStorage.removeItem(AUTOSAVE_KEY);
      } catch {
        // Same non-fatal autosave-storage note as saveDraft above.
      }
      await queryClient.invalidateQueries({ queryKey: caseKeys.list() });
      router.push(`/applications/${encodeURIComponent(created.reference)}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save the application.');
      setSubmitting(false);
    }
  }

  return (
    <PageContainer className="max-w-none">
      <PageHeader
        title="New application"
        subtitle={productInfo(form.useCase)?.label ?? 'Choose a loan product to begin'}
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

          {currentStep === 1 && <StepProduct form={form} onChoose={chooseProduct} errors={stepErrors[1] ?? {}} />}
          {currentStep === 2 && <StepApplicant form={form} patch={patch} errors={stepErrors[2] ?? {}} />}
          {currentStep === 3 && <StepResidence form={form} patch={patch} errors={stepErrors[3] ?? {}} />}
          {currentStep === 4 && <StepEmployment form={form} patch={patch} errors={stepErrors[4] ?? {}} />}
          {currentStep === 5 && <StepIncome form={form} patch={patch} errors={stepErrors[5] ?? {}} />}
          {currentStep === 6 && <StepExposure form={form} patch={patch} />}
          {currentStep === 7 && <StepFinancing form={form} patch={patch} errors={stepErrors[7] ?? {}} />}
          {currentStep === 8 && <StepProductDetails form={form} patch={patch} errors={stepErrors[8] ?? {}} />}
          {currentStep === 9 && <StepConsent form={form} patch={patch} />}
          {currentStep === 10 && <StepDocuments form={form} patch={patch} />}
          {currentStep === 11 && <StepReview form={form} onEditStep={goToStep} errors={stepErrors[11] ?? {}} patch={patch} />}

          {submitError && <Callout tone="warning" icon={AlertTriangleIcon} title="The application was not saved" description={submitError} />}

          <div className="mt-2 flex items-center justify-between border-t border-border pt-4">
            <Button variant="secondary" disabled={currentStep === 1 || submitting} onClick={() => setCurrentStep((s) => s - 1)}>
              Back
            </Button>
            {currentStep < STEPS.length ? (
              <Button onClick={handleNext}>Continue</Button>
            ) : (
              <Button onClick={handleSubmit} disabled={submitting}>
                {submitting ? 'Saving...' : 'Submit application'}
              </Button>
            )}
          </div>
        </Panel>

        <IntakeSummaryCard form={form} completenessPct={completenessPct} />
      </div>
    </PageContainer>
  );
}

function StepProduct({ form, onChoose, errors }: { form: IntakeFormState; onChoose: (u: IntakeFormState['useCase']) => void; errors: StepErrors }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">What is the loan for?</h2>
      <p className="text-caption text-text-tertiary">
        The product decides which data is requested, how the applicant is scored, and which details the next steps ask for.
      </p>
      <div role="radiogroup" aria-label="Loan product" className="grid gap-3 sm:grid-cols-2">
        {PRODUCTS.map((product) => {
          const selected = form.useCase === product.key;
          return (
            <button
              key={product.key}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChoose(product.key)}
              className={`flex flex-col gap-1 rounded-lg border p-4 text-left transition-colors ${
                selected ? 'border-accent bg-accent-subtle' : 'border-border hover:border-border-strong'
              }`}
            >
              <span className="text-body-strong font-semibold text-text">{product.label}</span>
              <span className="text-body text-text-secondary">{product.summary}</span>
              <span className="mt-1 text-caption text-text-tertiary">{product.needs}</span>
            </button>
          );
        })}
      </div>
      {errors.useCase && <p className="text-caption text-danger">{errors.useCase}</p>}
    </div>
  );
}

function StepProductDetails({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  if (form.useCase === 'car_loan') {
    const v = form.vehicle;
    const set = (fields: Partial<IntakeFormState['vehicle']>) => patch({ vehicle: { ...v, ...fields } });
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-title font-semibold text-text">Vehicle details</h2>
        <TextField label="Make" value={v.make} onChange={(x) => set({ make: x })} placeholder="Toyota" error={errors.vehicleMake} />
        <TextField label="Model" value={v.model} onChange={(x) => set({ model: x })} placeholder="Corolla" error={errors.vehicleModel} />
        <NumberField label="Year of manufacture" prefix="" value={v.yearOfManufacture} onChange={(x) => set({ yearOfManufacture: x })} error={errors.vehicleYear} />
        <NumberField label="Vehicle price" value={v.vehiclePricePKR} onChange={(x) => set({ vehiclePricePKR: x })} error={errors.vehiclePrice} />
        <NumberField label="Down payment" value={v.downPaymentPKR} onChange={(x) => set({ downPaymentPKR: x })} error={errors.downPayment} />
        <div>
          <label className="mb-1.5 block text-body-strong font-medium text-text">Condition</label>
          <SegmentedControl value={v.natureOfVehicle} onChange={(x) => set({ natureOfVehicle: x })} options={[{ value: 'new', label: 'New' }, { value: 'used_old', label: 'Used' }]} />
        </div>
        <div>
          <label className="mb-1.5 block text-body-strong font-medium text-text">Use</label>
          <SegmentedControl value={v.vehicleUse} onChange={(x) => set({ vehicleUse: x })} options={[{ value: 'personal', label: 'Personal' }, { value: 'commercial', label: 'Commercial' }]} />
        </div>
      </div>
    );
  }

  if (form.useCase === 'home_loan') {
    const p = form.property;
    const set = (fields: Partial<IntakeFormState['property']>) => patch({ property: { ...p, ...fields } });
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-title font-semibold text-text">Property details</h2>
        <div>
          <label className="mb-1.5 block text-body-strong font-medium text-text">Property type</label>
          <SegmentedControl value={p.propertyType} onChange={(x) => set({ propertyType: x })} options={[{ value: 'house', label: 'House' }, { value: 'apartment', label: 'Apartment' }, { value: 'plot', label: 'Plot' }]} />
        </div>
        <TextField label="Location" value={p.location} onChange={(x) => set({ location: x })} placeholder="DHA Phase 6, Karachi" error={errors.propertyLocation} />
        <NumberField label="Area (square yards)" prefix="" value={p.areaSqYd} onChange={(x) => set({ areaSqYd: x })} error={errors.propertyArea} />
        <NumberField label="Property value" value={p.propertyValuePKR} onChange={(x) => set({ propertyValuePKR: x })} error={errors.propertyValue} />
        <SelectField
          label="Ownership"
          value={p.ownershipType}
          onChange={(x) => set({ ownershipType: x })}
          options={[{ value: 'freehold', label: 'Freehold' }, { value: 'leasehold', label: 'Leasehold' }, { value: 'under_construction', label: 'Under construction' }]}
        />
      </div>
    );
  }

  if (form.useCase === 'sme_lending') {
    const b = form.business;
    const set = (fields: Partial<IntakeFormState['business']>) => patch({ business: { ...b, ...fields } });
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-title font-semibold text-text">Business details</h2>
        <p className="text-caption text-text-tertiary">
          SME lending is scored on the business, not the person: the registration number below is what the data providers look up.
        </p>
        <TextField label="Business registration number (BRN)" value={b.brn} onChange={(x) => set({ brn: x })} placeholder="BRN-424012222224" error={errors.brn} />
        <TextField label="Company name" value={b.companyName} onChange={(x) => set({ companyName: x })} />
        <NumberField label="Annual revenue" value={b.totalRevenuePKR} onChange={(x) => set({ totalRevenuePKR: x })} error={errors.totalRevenue} />
        <NumberField label="Net profit" value={b.netProfitPKR} onChange={(x) => set({ netProfitPKR: x })} />
        <NumberField label="Operating cash flow" value={b.operatingCashFlowPKR} onChange={(x) => set({ operatingCashFlowPKR: x })} />
        <NumberField label="Total assets" value={b.totalAssetsPKR} onChange={(x) => set({ totalAssetsPKR: x })} error={errors.totalAssets} />
        <NumberField label="Current assets" value={b.currentAssetsPKR} onChange={(x) => set({ currentAssetsPKR: x })} error={errors.currentAssets} />
        <NumberField label="Total liabilities" value={b.totalLiabilitiesPKR} onChange={(x) => set({ totalLiabilitiesPKR: x })} />
        <NumberField label="Current liabilities" value={b.currentLiabilitiesPKR} onChange={(x) => set({ currentLiabilitiesPKR: x })} error={errors.currentLiabilities} />
        <NumberField label="Shareholder equity" value={b.shareholderEquityPKR} onChange={(x) => set({ shareholderEquityPKR: x })} />
      </div>
    );
  }

  if (form.useCase === 'bnpl') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-title font-semibold text-text">Purchase details</h2>
        <p className="text-caption text-text-tertiary">Optional. BNPL is scored from the applicant’s own data, so nothing here changes the score.</p>
        <TextField label="Merchant" value={form.bnpl.merchantName} onChange={(x) => patch({ bnpl: { ...form.bnpl, merchantName: x } })} />
        <TextField label="What is being bought" value={form.bnpl.purchaseDescription} onChange={(x) => patch({ bnpl: { ...form.bnpl, purchaseDescription: x } })} />
      </div>
    );
  }

  return <p className="text-body text-text-secondary">Choose a loan product in the first step to see its details.</p>;
}

function StepApplicant({ form, patch, errors }: { form: IntakeFormState; patch: (f: Partial<IntakeFormState>) => void; errors: StepErrors }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Applicant & segment</h2>
      <SelectField
        label="Fill from a demo applicant (optional)"
        value={DEMO_APPLICANTS.find((a) => a.cnic === form.cnic)?.cnic ?? ''}
        onChange={(cnic) => {
          const person = DEMO_APPLICANTS.find((a) => a.cnic === cnic);
          if (person) patch(demoApplicantPatch(person, form));
        }}
        options={[
          { value: '', label: 'Enter the applicant by hand' },
          ...DEMO_APPLICANTS.map((a) => ({ value: a.cnic, label: `${a.name} - ${a.archetype}, Rs ${a.monthlyIncome.toLocaleString()}/month${a.business ? ', owns a business' : ''}` })),
        ]}
      />
      <p className="-mt-2 text-caption text-text-tertiary">
        Only these people have records at the data providers, so only they can be scored. Anyone else is saved but cannot be scored here.
      </p>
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
  const product = productInfo(form.useCase);
  // The segment cap is a Personal Finance policy; it applies to the short-term products, not to a long-term home loan.
  const maxTenure = product?.segmentTenureCap === false ? Infinity : maxTenureForSegment(form.segment);
  const tenureOptions = product?.tenureOptionsMonths ?? [12, 24, 36, 48, 60];
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-text">Financing request</h2>
      <NumberField label="Requested amount" urdu="درخواست کردہ رقم" value={form.requestedAmountPKR} onChange={(v) => patch({ requestedAmountPKR: v })} error={errors.requestedAmountPKR} />
      {product && (<p className="-mt-2 text-caption text-text-tertiary">{product.label}: Rs {product.minAmountPKR.toLocaleString()} to Rs {product.maxAmountPKR.toLocaleString()}.</p>)}
      <div>
        <label className="mb-1.5 block text-body-strong font-medium text-text">Tenure</label>
        <SegmentedControl
          value={form.tenureMonths}
          onChange={(v) => patch({ tenureMonths: v })}
          options={tenureOptions.map((m) => ({
            value: m,
            label: m >= 24 && m % 12 === 0 ? `${m / 12} yr` : `${m} mo`,
            disabled: m > maxTenure,
            disabledReason: m > maxTenure ? `Not available for this segment (maximum ${maxTenure} months).` : undefined,
          }))}
        />
        {errors.tenureMonths && <p className="mt-1 text-caption text-danger">{errors.tenureMonths}</p>}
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
            customerId={customerIdFor(form) || 'pending-id'}
            useCase={form.useCase ?? 'bnpl'}
            productLabel={productInfo(form.useCase)?.label ?? 'Loan'}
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
  useCase,
  productLabel,
  partnerToken,
  selected,
  onToggleSelected,
}: {
  institutionId: string;
  institutionName: string;
  customerId: string;
  useCase: BackendUseCase;
  productLabel: string;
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
                { customerId, institutionId, domain: 'banking', useCase, scopes: ['accounts', 'transactions'], purpose: `${productLabel} application` },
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
      {STEPS.slice(0, 10).map((s) => (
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
