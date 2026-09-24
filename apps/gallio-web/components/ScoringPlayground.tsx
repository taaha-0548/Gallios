"use client";

import React, { useState } from "react";
import {
  Zap,
  Car,
  Home,
  Briefcase,
  Play,
  Link2,
  RefreshCw,
  CheckCircle2,
  CircleDashed,
  ChevronDown,
  Plus,
  Trash2,
} from "lucide-react";
import { Collapsible } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Panel, Group } from "./Surface";
import {
  DEFAULT_CAR_LOAN_DETAILS,
  EMPTY_LIABILITY_ROW,
  buildCarLoanExtras,
  type CarLoanDetailsFormState,
  type VehicleDetailsFormState,
  type ApplicantIdentityFormState,
  type CurrentEmploymentFormState,
  type BusinessDetailsFormState,
  type EmploymentFormState,
  type LiabilityRowFormState,
  type ReferenceFormState,
} from "@/lib/carLoanForm";

// Re-exported so app/applications/[id]/page.tsx can keep importing these from
// @/components/ScoringPlayground — the shapes/converter now live in lib/carLoanForm.ts
// purely because the full Meezan Ijarah field set made the inline version unwieldy.
export { DEFAULT_CAR_LOAN_DETAILS, buildCarLoanExtras };
export type { CarLoanDetailsFormState };

interface ScoringPlaygroundProps {
  useCase: string;
  onUseCaseChange: (useCase: string) => void;
  customerId: string;
  onCustomerIdChange: (id: string) => void;
  connectionsCount: number;
  onOpenConnectModal: () => void;
  onExecuteScoring: () => void;
  isLoading: boolean;
  pipelineStep: number;
  requestedAmount: number;
  declaredIncome: number;
  tenureMonths: number;
  onRequestedAmountChange: (v: number) => void;
  onDeclaredIncomeChange: (v: number) => void;
  onTenureMonthsChange: (v: number) => void;
  carLoanDetails: CarLoanDetailsFormState;
  onCarLoanDetailsChange: (next: CarLoanDetailsFormState) => void;
}

function CollapsibleSection({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="border-t border-border pt-3">
      <Collapsible.Trigger className="flex w-full items-center justify-between text-left">
        <div>
          <div className="text-[11.5px] font-medium text-foreground">{title}</div>
          {subtitle && <p className="mt-0.5 text-[10.5px] text-muted">{subtitle}</p>}
        </div>
        <ChevronDown size={14} className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </Collapsible.Trigger>
      <Collapsible.Content className="mt-3 flex flex-col gap-3">{children}</Collapsible.Content>
    </Collapsible.Root>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div>
      <label className="text-[11.5px] font-medium text-muted">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-sm border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted focus:border-accent focus:outline-none"
      />
    </div>
  );
}

// Precise numeric entry for figures that affect the underwriting decision — a
// staff member types the exact amount rather than drags toward an approximation.
// Clamped to [min, max] on every change so the value passed upstream is always
// valid, without blocking mid-edit keystrokes (e.g. typing "1" en route to "150000").
function CurrencyField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <label className="text-[11.5px] font-medium text-muted">{label}</label>
      <div className="mt-1.5 flex items-center gap-1.5 rounded-sm border border-border bg-background px-3 py-2 focus-within:border-accent">
        {!suffix && <span className="shrink-0 text-[11px] text-muted">PKR</span>}
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const raw = Number(e.target.value);
            if (Number.isNaN(raw)) return;
            onChange(Math.min(Math.max(raw, min), max));
          }}
          className="w-full min-w-0 bg-transparent font-mono text-[13px] text-foreground focus:outline-none"
        />
        {suffix && <span className="shrink-0 text-[11px] text-muted">{suffix}</span>}
      </div>
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder = "Select...",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <div>
      <label className="text-[11.5px] font-medium text-muted">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full rounded-sm border border-border bg-background px-3 py-2 text-[13px] text-foreground focus:border-accent focus:outline-none"
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function CheckboxField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[11.5px] font-medium text-muted">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 rounded-sm border-border accent-accent"
      />
      {label}
    </label>
  );
}

const LEGAL_ENTITY_OPTIONS = [
  { value: "proprietorship", label: "Proprietorship" },
  { value: "partnership", label: "Partnership" },
  { value: "private_limited", label: "Private limited" },
  { value: "public_limited", label: "Public limited" },
  { value: "government", label: "Government" },
  { value: "other", label: "Other" },
];

const BUSINESS_NATURE_OPTIONS = [
  { value: "manufacturing", label: "Manufacturing" },
  { value: "services", label: "Services" },
  { value: "trading", label: "Trading" },
];

export default function ScoringPlayground({
  useCase,
  onUseCaseChange,
  customerId,
  onCustomerIdChange,
  connectionsCount,
  onOpenConnectModal,
  onExecuteScoring,
  isLoading,
  pipelineStep,
  requestedAmount,
  declaredIncome,
  tenureMonths,
  onRequestedAmountChange,
  onDeclaredIncomeChange,
  onTenureMonthsChange,
  carLoanDetails,
  onCarLoanDetailsChange,
}: ScoringPlaygroundProps) {
  const useCases = [
    { id: "bnpl", title: "BNPL", icon: Zap },
    { id: "car_loan", title: "Car Loan", icon: Car },
    { id: "home_loan", title: "Home Loan", icon: Home },
    { id: "sme_lending", title: "SME Credit", icon: Briefcase },
  ];

  function patchCarLoanDetails<K extends keyof CarLoanDetailsFormState>(
    section: K,
    patch: Partial<CarLoanDetailsFormState[K]>
  ) {
    onCarLoanDetailsChange({
      ...carLoanDetails,
      [section]: { ...carLoanDetails[section], ...patch },
    });
  }

  function patchEmployment<K extends keyof EmploymentFormState>(
    field: K,
    patch: EmploymentFormState[K] extends object ? Partial<EmploymentFormState[K]> : EmploymentFormState[K]
  ) {
    const current = carLoanDetails.employment[field];
    const next =
      typeof current === "object" && current !== null
        ? { ...current, ...(patch as object) }
        : patch;
    onCarLoanDetailsChange({
      ...carLoanDetails,
      employment: { ...carLoanDetails.employment, [field]: next },
    });
  }

  function updateReference(index: 0 | 1, patch: Partial<ReferenceFormState>) {
    const next = [...carLoanDetails.references] as [ReferenceFormState, ReferenceFormState];
    next[index] = { ...next[index], ...patch };
    onCarLoanDetailsChange({ ...carLoanDetails, references: next });
  }

  function addLiabilityRow() {
    patchCarLoanDetails("otherAssetsAndLiabilities", {
      existingLiabilities: [...carLoanDetails.otherAssetsAndLiabilities.existingLiabilities, { ...EMPTY_LIABILITY_ROW }],
    });
  }

  function removeLiabilityRow(index: number) {
    patchCarLoanDetails("otherAssetsAndLiabilities", {
      existingLiabilities: carLoanDetails.otherAssetsAndLiabilities.existingLiabilities.filter((_, i) => i !== index),
    });
  }

  function updateLiabilityRow(index: number, patch: Partial<LiabilityRowFormState>) {
    patchCarLoanDetails("otherAssetsAndLiabilities", {
      existingLiabilities: carLoanDetails.otherAssetsAndLiabilities.existingLiabilities.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      ),
    });
  }

  const isSalariedFlow =
    carLoanDetails.employment.employmentType !== "self_employed" &&
    carLoanDetails.employment.employmentType !== "business";

  // Staff-facing labels for the scoring pipeline — describe what each step does for
  // the case, not the backend component that does it (no "OAuth JWT" / "Redis" /
  // "LangGraph" — an underwriter doesn't need our stack to read a case status).
  const pipelineSteps = [
    { step: 1, label: "Authenticating" },
    { step: 2, label: "Fetching provider data" },
    { step: 3, label: "Checking cached score" },
    { step: 4, label: "Running risk model" },
    { step: 5, label: "Complete" },
  ];

  return (
    <Panel className="flex flex-col gap-5 p-5">
      <div>
        <label className="text-[10.5px] font-medium uppercase tracking-wide text-muted">
          Underwriting product
        </label>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {useCases.map((uc) => {
            const Icon = uc.icon;
            const active = useCase === uc.id;
            return (
              <button
                key={uc.id}
                onClick={() => onUseCaseChange(uc.id)}
                className={`flex items-center justify-center gap-1.5 rounded border px-2 py-2 text-[12px] font-medium transition-colors ${
                  active
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-border text-muted hover:text-foreground"
                }`}
              >
                <Icon size={13} />
                {uc.title}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-[11.5px] font-medium text-muted">Customer subject ID (CNIC/BRN)</label>
          <input
            type="text"
            value={customerId}
            onChange={(e) => onCustomerIdChange(e.target.value)}
            placeholder="e.g. 42101-1234567-1"
            className="mt-1.5 w-full rounded-sm border border-border bg-background px-3 py-2 font-mono text-[13px] text-foreground placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div>
          <label className="text-[11.5px] font-medium text-muted">Financial connections</label>
          <button
            onClick={onOpenConnectModal}
            className="mt-1.5 flex w-full items-center justify-between rounded-sm border border-border bg-background px-3 py-2 text-[13px] transition-colors hover:border-accent"
          >
            <span className="flex items-center gap-2 text-foreground">
              <Link2 size={14} className="text-accent" />
              Connections
            </span>
            <span className="rounded bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">
              {connectionsCount} connected
            </span>
          </button>
        </div>
      </div>

      <Group className="grid grid-cols-3 gap-4 border-t border-border pt-4">
        <CurrencyField
          label="Requested amount"
          value={requestedAmount}
          min={10000}
          max={5000000}
          step={10000}
          onChange={onRequestedAmountChange}
        />
        <CurrencyField
          label="Declared monthly income"
          value={declaredIncome}
          min={20000}
          max={1000000}
          step={10000}
          onChange={onDeclaredIncomeChange}
        />
        <CurrencyField
          label="Requested tenure"
          value={tenureMonths}
          min={1}
          max={60}
          step={1}
          suffix="months"
          onChange={onTenureMonthsChange}
        />
      </Group>

      {useCase === "car_loan" && (
        <div className="flex flex-col border-t border-border pt-4">
          <p className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-muted">
            Ijarah / auto loan details
          </p>

          <CollapsibleSection title="Personal information">
            <CheckboxField
              label="Applicant declares Pakistani nationality"
              checked={carLoanDetails.identity.isPakistaniNational}
              onChange={(v) => patchCarLoanDetails("identity", { isPakistaniNational: v })}
            />
            <div className="grid grid-cols-3 gap-3">
              <TextField
                label="Father / husband name"
                placeholder="Muhammad Ali"
                value={carLoanDetails.identity.fatherOrHusbandName}
                onChange={(v) => patchCarLoanDetails("identity", { fatherOrHusbandName: v })}
              />
              <TextField
                label="Mother's maiden name"
                placeholder="Fatima"
                value={carLoanDetails.identity.mothersMaidenName}
                onChange={(v) => patchCarLoanDetails("identity", { mothersMaidenName: v })}
              />
              <TextField
                label="Date of birth"
                type="date"
                value={carLoanDetails.identity.dateOfBirth}
                onChange={(v) => patchCarLoanDetails("identity", { dateOfBirth: v })}
              />
              <SelectField
                label="Gender"
                value={carLoanDetails.identity.gender}
                onChange={(v) => patchCarLoanDetails("identity", { gender: v as ApplicantIdentityFormState["gender"] })}
                options={[
                  { value: "male", label: "Male" },
                  { value: "female", label: "Female" },
                ]}
              />
              <SelectField
                label="Marital status"
                value={carLoanDetails.identity.maritalStatus}
                onChange={(v) =>
                  patchCarLoanDetails("identity", { maritalStatus: v as ApplicantIdentityFormState["maritalStatus"] })
                }
                options={[
                  { value: "single", label: "Single" },
                  { value: "married", label: "Married" },
                  { value: "other", label: "Other" },
                ]}
              />
              <TextField
                label="Educational qualification"
                placeholder="Masters"
                value={carLoanDetails.identity.educationalQualification}
                onChange={(v) => patchCarLoanDetails("identity", { educationalQualification: v })}
              />
              <TextField
                label="Institute"
                placeholder="LUMS"
                value={carLoanDetails.identity.institute}
                onChange={(v) => patchCarLoanDetails("identity", { institute: v })}
              />
              <TextField
                label="School-going children"
                type="number"
                placeholder="2"
                value={carLoanDetails.identity.numSchoolGoingChildren}
                onChange={(v) => patchCarLoanDetails("identity", { numSchoolGoingChildren: v })}
              />
              <TextField
                label="Other dependants"
                type="number"
                placeholder="1"
                value={carLoanDetails.identity.otherDependants}
                onChange={(v) => patchCarLoanDetails("identity", { otherDependants: v })}
              />
              <TextField
                label="Old NIC (legacy format)"
                placeholder="A-123456"
                value={carLoanDetails.identity.nicOld}
                onChange={(v) => patchCarLoanDetails("identity", { nicOld: v })}
              />
              <TextField
                label="NTN"
                placeholder="1234567-8"
                value={carLoanDetails.identity.ntn}
                onChange={(v) => patchCarLoanDetails("identity", { ntn: v })}
              />
            </div>

            <p className="mt-1 text-[10.5px] text-muted">Residential</p>
            <div className="grid grid-cols-3 gap-3">
              <TextField
                label="Current residential address"
                placeholder="House 12, Street 4, DHA Phase 5, Lahore"
                value={carLoanDetails.identity.currentResidentialAddress}
                onChange={(v) => patchCarLoanDetails("identity", { currentResidentialAddress: v })}
              />
              <TextField
                label="Residential phone"
                placeholder="042-111222333"
                value={carLoanDetails.identity.residentialPhone}
                onChange={(v) => patchCarLoanDetails("identity", { residentialPhone: v })}
              />
              <TextField
                label="Cell number"
                placeholder="0300-1234567"
                value={carLoanDetails.identity.cellNumber}
                onChange={(v) => patchCarLoanDetails("identity", { cellNumber: v })}
              />
              <SelectField
                label="Residential status"
                value={carLoanDetails.identity.residentialStatus}
                onChange={(v) =>
                  patchCarLoanDetails("identity", {
                    residentialStatus: v as ApplicantIdentityFormState["residentialStatus"],
                  })
                }
                options={[
                  { value: "owned_goodwill", label: "Owned (goodwill)" },
                  { value: "rented", label: "Rented" },
                  { value: "parents", label: "Parents" },
                  { value: "other", label: "Other" },
                ]}
              />
              <SelectField
                label="Accommodation type"
                value={carLoanDetails.identity.accommodationType}
                onChange={(v) =>
                  patchCarLoanDetails("identity", {
                    accommodationType: v as ApplicantIdentityFormState["accommodationType"],
                  })
                }
                options={[
                  { value: "house", label: "House" },
                  { value: "apartment", label: "Apartment" },
                  { value: "portion", label: "Portion" },
                  { value: "other", label: "Other" },
                ]}
              />
              {carLoanDetails.identity.residentialStatus === "rented" && (
                <TextField
                  label="Monthly rent (PKR)"
                  type="number"
                  placeholder="45000"
                  value={carLoanDetails.identity.monthlyRent}
                  onChange={(v) => patchCarLoanDetails("identity", { monthlyRent: v })}
                />
              )}
              <TextField
                label="Accommodation area size"
                type="number"
                placeholder="500"
                value={carLoanDetails.identity.accommodationAreaSize}
                onChange={(v) => patchCarLoanDetails("identity", { accommodationAreaSize: v })}
              />
              <TextField
                label="Residing at current address since"
                type="date"
                value={carLoanDetails.identity.residingAtCurrentAddressSince}
                onChange={(v) => patchCarLoanDetails("identity", { residingAtCurrentAddressSince: v })}
              />
              <TextField
                label="Residing in city since"
                type="date"
                value={carLoanDetails.identity.residingInCitySince}
                onChange={(v) => patchCarLoanDetails("identity", { residingInCitySince: v })}
              />
              <TextField
                label="Permanent residential address"
                placeholder="Village Chak 45, Tehsil Pattoki, District Kasur"
                value={carLoanDetails.identity.permanentResidentialAddress}
                onChange={(v) => patchCarLoanDetails("identity", { permanentResidentialAddress: v })}
              />
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Employment">
            <SelectField
              label="Employment type"
              value={carLoanDetails.employment.employmentType}
              onChange={(v) => patchEmployment("employmentType", v as EmploymentFormState["employmentType"])}
              options={[
                { value: "salaried", label: "Salaried" },
                { value: "self_employed", label: "Self-employed" },
                { value: "business", label: "Business" },
              ]}
            />
          </CollapsibleSection>

          {isSalariedFlow ? (
            <>
              <CollapsibleSection title="Current employment" subtitle="Salaried applicants">
                <div className="grid grid-cols-3 gap-3">
                  <TextField
                    label="Company name"
                    placeholder="Systems Limited"
                    value={carLoanDetails.employment.currentEmployment.companyName}
                    onChange={(v) => patchEmployment("currentEmployment", { companyName: v })}
                  />
                  <TextField
                    label="Company address"
                    placeholder="Plot 34, STZ, Lahore"
                    value={carLoanDetails.employment.currentEmployment.companyAddress}
                    onChange={(v) => patchEmployment("currentEmployment", { companyAddress: v })}
                  />
                  <TextField
                    label="Company phone"
                    placeholder="042-111333444"
                    value={carLoanDetails.employment.currentEmployment.companyPhone}
                    onChange={(v) => patchEmployment("currentEmployment", { companyPhone: v })}
                  />
                  <TextField
                    label="Company fax"
                    placeholder="042-111333445"
                    value={carLoanDetails.employment.currentEmployment.companyFax}
                    onChange={(v) => patchEmployment("currentEmployment", { companyFax: v })}
                  />
                  <TextField
                    label="Designation"
                    placeholder="Senior Manager"
                    value={carLoanDetails.employment.currentEmployment.designation}
                    onChange={(v) => patchEmployment("currentEmployment", { designation: v })}
                  />
                  <TextField
                    label="Employed since"
                    type="date"
                    value={carLoanDetails.employment.currentEmployment.employedSince}
                    onChange={(v) => patchEmployment("currentEmployment", { employedSince: v })}
                  />
                  <TextField
                    label="Total career (years)"
                    type="number"
                    placeholder="12"
                    value={carLoanDetails.employment.currentEmployment.totalCareerYears}
                    onChange={(v) => patchEmployment("currentEmployment", { totalCareerYears: v })}
                  />
                  <TextField
                    label="Employment range from"
                    type="date"
                    value={carLoanDetails.employment.currentEmployment.employmentRangeFrom}
                    onChange={(v) => patchEmployment("currentEmployment", { employmentRangeFrom: v })}
                  />
                  <TextField
                    label="Employment range to"
                    type="date"
                    value={carLoanDetails.employment.currentEmployment.employmentRangeTo}
                    onChange={(v) => patchEmployment("currentEmployment", { employmentRangeTo: v })}
                  />
                  <SelectField
                    label="Employment status"
                    value={carLoanDetails.employment.currentEmployment.employmentStatus}
                    onChange={(v) =>
                      patchEmployment("currentEmployment", {
                        employmentStatus: v as CurrentEmploymentFormState["employmentStatus"],
                      })
                    }
                    options={[
                      { value: "permanent", label: "Permanent" },
                      { value: "contractual", label: "Contractual" },
                    ]}
                  />
                  <SelectField
                    label="Legal entity"
                    value={carLoanDetails.employment.currentEmployment.legalEntity}
                    onChange={(v) =>
                      patchEmployment("currentEmployment", {
                        legalEntity: v as CurrentEmploymentFormState["legalEntity"],
                      })
                    }
                    options={LEGAL_ENTITY_OPTIONS}
                  />
                  <SelectField
                    label="Nature of business"
                    value={carLoanDetails.employment.currentEmployment.natureOfBusiness}
                    onChange={(v) =>
                      patchEmployment("currentEmployment", {
                        natureOfBusiness: v as CurrentEmploymentFormState["natureOfBusiness"],
                      })
                    }
                    options={BUSINESS_NATURE_OPTIONS}
                  />
                  <TextField
                    label="Gross salary (PKR)"
                    type="number"
                    placeholder="350000"
                    value={carLoanDetails.employment.currentEmployment.grossSalary}
                    onChange={(v) => patchEmployment("currentEmployment", { grossSalary: v })}
                  />
                  <TextField
                    label="Net take-home income (PKR)"
                    type="number"
                    placeholder="280000"
                    value={carLoanDetails.employment.currentEmployment.netTakeHomeIncome}
                    onChange={(v) => patchEmployment("currentEmployment", { netTakeHomeIncome: v })}
                  />
                  <TextField
                    label="Spouse income (PKR)"
                    type="number"
                    placeholder="80000"
                    value={carLoanDetails.employment.currentEmployment.spouseIncome}
                    onChange={(v) => patchEmployment("currentEmployment", { spouseIncome: v })}
                  />
                  <TextField
                    label="Other income (PKR)"
                    type="number"
                    placeholder="50000"
                    value={carLoanDetails.employment.currentEmployment.otherIncome}
                    onChange={(v) => patchEmployment("currentEmployment", { otherIncome: v })}
                  />
                  {carLoanDetails.employment.currentEmployment.otherIncome.trim() && (
                    <TextField
                      label="Other income source"
                      placeholder="Rental income"
                      value={carLoanDetails.employment.currentEmployment.otherIncomeSource}
                      onChange={(v) => patchEmployment("currentEmployment", { otherIncomeSource: v })}
                    />
                  )}
                </div>
              </CollapsibleSection>

              <CollapsibleSection title="Previous employment" subtitle="Optional">
                <div className="grid grid-cols-3 gap-3">
                  <TextField
                    label="Company name"
                    placeholder="Acme Textiles Ltd."
                    value={carLoanDetails.employment.previousEmployer.companyName}
                    onChange={(v) => patchEmployment("previousEmployer", { companyName: v })}
                  />
                  <TextField
                    label="Address"
                    placeholder="Plot 12, Industrial Estate, Karachi"
                    value={carLoanDetails.employment.previousEmployer.address}
                    onChange={(v) => patchEmployment("previousEmployer", { address: v })}
                  />
                  <TextField
                    label="Phone"
                    placeholder="021-111222333"
                    value={carLoanDetails.employment.previousEmployer.phone}
                    onChange={(v) => patchEmployment("previousEmployer", { phone: v })}
                  />
                  <TextField
                    label="Fax"
                    placeholder="021-111222334"
                    value={carLoanDetails.employment.previousEmployer.fax}
                    onChange={(v) => patchEmployment("previousEmployer", { fax: v })}
                  />
                  <TextField
                    label="Designation"
                    placeholder="Assistant Manager"
                    value={carLoanDetails.employment.previousEmployer.designation}
                    onChange={(v) => patchEmployment("previousEmployer", { designation: v })}
                  />
                  <TextField
                    label="Employed from"
                    type="date"
                    value={carLoanDetails.employment.previousEmployer.employedFrom}
                    onChange={(v) => patchEmployment("previousEmployer", { employedFrom: v })}
                  />
                  <TextField
                    label="Employed to"
                    type="date"
                    value={carLoanDetails.employment.previousEmployer.employedTo}
                    onChange={(v) => patchEmployment("previousEmployer", { employedTo: v })}
                  />
                </div>
              </CollapsibleSection>
            </>
          ) : (
            <CollapsibleSection title="Businessmen & self-employed" subtitle="Mutually exclusive with salaried employment">
              <div className="grid grid-cols-3 gap-3">
                <TextField
                  label="Company name"
                  placeholder="Ali Traders"
                  value={carLoanDetails.employment.business.companyName}
                  onChange={(v) => patchEmployment("business", { companyName: v })}
                />
                <TextField
                  label="Address"
                  placeholder="Shop 12, Hall Road, Lahore"
                  value={carLoanDetails.employment.business.address}
                  onChange={(v) => patchEmployment("business", { address: v })}
                />
                <TextField
                  label="Phone"
                  placeholder="042-111555666"
                  value={carLoanDetails.employment.business.phone}
                  onChange={(v) => patchEmployment("business", { phone: v })}
                />
                <TextField
                  label="Fax"
                  placeholder="042-111555667"
                  value={carLoanDetails.employment.business.fax}
                  onChange={(v) => patchEmployment("business", { fax: v })}
                />
                <SelectField
                  label="Nature of business premises"
                  value={carLoanDetails.employment.business.natureOfBusinessPremises}
                  onChange={(v) =>
                    patchEmployment("business", {
                      natureOfBusinessPremises: v as BusinessDetailsFormState["natureOfBusinessPremises"],
                    })
                  }
                  options={[
                    { value: "shared", label: "Shared" },
                    { value: "owned_goodwill", label: "Owned (goodwill)" },
                    { value: "rented", label: "Rented" },
                  ]}
                />
                {carLoanDetails.employment.business.natureOfBusinessPremises === "rented" && (
                  <TextField
                    label="Rent per month (PKR)"
                    type="number"
                    placeholder="60000"
                    value={carLoanDetails.employment.business.rentPerMonth}
                    onChange={(v) => patchEmployment("business", { rentPerMonth: v })}
                  />
                )}
                <SelectField
                  label="Legal entity"
                  value={carLoanDetails.employment.business.legalEntity}
                  onChange={(v) =>
                    patchEmployment("business", { legalEntity: v as BusinessDetailsFormState["legalEntity"] })
                  }
                  options={LEGAL_ENTITY_OPTIONS}
                />
                <SelectField
                  label="Nature of business"
                  value={carLoanDetails.employment.business.natureOfBusiness}
                  onChange={(v) =>
                    patchEmployment("business", { natureOfBusiness: v as BusinessDetailsFormState["natureOfBusiness"] })
                  }
                  options={BUSINESS_NATURE_OPTIONS}
                />
                <TextField
                  label="Overall business experience (years)"
                  type="number"
                  placeholder="15"
                  value={carLoanDetails.employment.business.overallBusinessExperienceYears}
                  onChange={(v) => patchEmployment("business", { overallBusinessExperienceYears: v })}
                />
                <TextField
                  label="Years in current business"
                  type="number"
                  placeholder="6"
                  value={carLoanDetails.employment.business.yearsInCurrentBusiness}
                  onChange={(v) => patchEmployment("business", { yearsInCurrentBusiness: v })}
                />
                <TextField
                  label="NTN"
                  placeholder="7654321-0"
                  value={carLoanDetails.employment.business.ntn}
                  onChange={(v) => patchEmployment("business", { ntn: v })}
                />
                <TextField
                  label="Net take-home income (PKR)"
                  type="number"
                  placeholder="400000"
                  value={carLoanDetails.employment.business.netTakeHomeIncome}
                  onChange={(v) => patchEmployment("business", { netTakeHomeIncome: v })}
                />
                <TextField
                  label="Other income (PKR)"
                  type="number"
                  placeholder="30000"
                  value={carLoanDetails.employment.business.otherIncome}
                  onChange={(v) => patchEmployment("business", { otherIncome: v })}
                />
                {carLoanDetails.employment.business.otherIncome.trim() && (
                  <TextField
                    label="Sources of other income"
                    placeholder="Rental income from commercial property"
                    value={carLoanDetails.employment.business.sourcesOfOtherIncome}
                    onChange={(v) => patchEmployment("business", { sourcesOfOtherIncome: v })}
                  />
                )}
              </div>
              <TextField
                label="Business details"
                placeholder="Wholesale distribution of electronics."
                value={carLoanDetails.employment.business.businessDetails}
                onChange={(v) => patchEmployment("business", { businessDetails: v })}
              />
            </CollapsibleSection>
          )}

          <CollapsibleSection title="Bank account information">
            <div className="grid grid-cols-3 gap-3">
              <TextField
                label="Bank name"
                placeholder="Meezan Bank"
                value={carLoanDetails.bankAccount.bankName}
                onChange={(v) => patchCarLoanDetails("bankAccount", { bankName: v })}
              />
              <TextField
                label="Branch"
                placeholder="Gulberg Branch, Lahore"
                value={carLoanDetails.bankAccount.branch}
                onChange={(v) => patchCarLoanDetails("bankAccount", { branch: v })}
              />
              <TextField
                label="Account number"
                placeholder="01234567890123"
                value={carLoanDetails.bankAccount.accountNumber}
                onChange={(v) => patchCarLoanDetails("bankAccount", { accountNumber: v })}
              />
              <TextField
                label="Account since"
                type="date"
                value={carLoanDetails.bankAccount.accountSince}
                onChange={(v) => patchCarLoanDetails("bankAccount", { accountSince: v })}
              />
            </div>
            <CheckboxField
              label="Applicant holds a credit card"
              checked={carLoanDetails.bankAccount.hasCreditCard}
              onChange={(v) => patchCarLoanDetails("bankAccount", { hasCreditCard: v })}
            />
            {carLoanDetails.bankAccount.hasCreditCard && (
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="Issuing bank"
                  placeholder="HBL"
                  value={carLoanDetails.bankAccount.issuingBank}
                  onChange={(v) => patchCarLoanDetails("bankAccount", { issuingBank: v })}
                />
                <TextField
                  label="Credit limit (PKR)"
                  type="number"
                  placeholder="300000"
                  value={carLoanDetails.bankAccount.creditLimit}
                  onChange={(v) => patchCarLoanDetails("bankAccount", { creditLimit: v })}
                />
              </div>
            )}
          </CollapsibleSection>

          <CollapsibleSection title="Desired vehicle information">
            <div className="grid grid-cols-3 gap-3">
              <SelectField
                label="Nature of vehicle"
                value={carLoanDetails.vehicle.natureOfVehicle}
                onChange={(v) =>
                  patchCarLoanDetails("vehicle", { natureOfVehicle: v as VehicleDetailsFormState["natureOfVehicle"] })
                }
                options={[
                  { value: "new", label: "New" },
                  { value: "used_old", label: "Used / old" },
                ]}
              />
              {carLoanDetails.vehicle.natureOfVehicle === "used_old" && (
                <p className="col-span-2 self-end text-[10.5px] text-muted">
                  Used/old vehicles must not exceed 12 years of age at loan maturity.
                </p>
              )}
              <TextField
                label="Make"
                placeholder="Toyota"
                value={carLoanDetails.vehicle.make}
                onChange={(v) => patchCarLoanDetails("vehicle", { make: v })}
              />
              <TextField
                label="Model"
                placeholder="Corolla Altis"
                value={carLoanDetails.vehicle.model}
                onChange={(v) => patchCarLoanDetails("vehicle", { model: v })}
              />
              <TextField
                label="Year of manufacture"
                type="number"
                placeholder="2024"
                value={carLoanDetails.vehicle.yearOfManufacture}
                onChange={(v) => patchCarLoanDetails("vehicle", { yearOfManufacture: v })}
              />
              <TextField
                label="Engine size"
                placeholder="1600cc"
                value={carLoanDetails.vehicle.engineSize}
                onChange={(v) => patchCarLoanDetails("vehicle", { engineSize: v })}
              />
              <TextField
                label="Colour"
                placeholder="White"
                value={carLoanDetails.vehicle.colour}
                onChange={(v) => patchCarLoanDetails("vehicle", { colour: v })}
              />
              <TextField
                label="Vehicle price (PKR)"
                type="number"
                placeholder="4500000"
                value={carLoanDetails.vehicle.vehiclePrice}
                onChange={(v) => patchCarLoanDetails("vehicle", { vehiclePrice: v })}
              />
              <SelectField
                label="Vehicle status"
                value={carLoanDetails.vehicle.vehicleStatus}
                onChange={(v) =>
                  patchCarLoanDetails("vehicle", { vehicleStatus: v as VehicleDetailsFormState["vehicleStatus"] })
                }
                options={[
                  { value: "ready", label: "Ready" },
                  { value: "booking", label: "Booking" },
                ]}
              />
              <SelectField
                label="Vehicle use"
                value={carLoanDetails.vehicle.vehicleUse}
                onChange={(v) =>
                  patchCarLoanDetails("vehicle", { vehicleUse: v as VehicleDetailsFormState["vehicleUse"] })
                }
                options={[
                  { value: "personal", label: "Personal" },
                  { value: "commercial", label: "Commercial" },
                ]}
              />
              <TextField
                label="Down payment (PKR)"
                type="number"
                placeholder="900000"
                value={carLoanDetails.vehicle.downPaymentAmount}
                onChange={(v) => patchCarLoanDetails("vehicle", { downPaymentAmount: v })}
              />
              <TextField
                label="Security deposit % (refundable, distinct from down payment)"
                type="number"
                placeholder="20"
                value={carLoanDetails.vehicle.securityDepositPercent}
                onChange={(v) => patchCarLoanDetails("vehicle", { securityDepositPercent: v })}
              />
              <TextField
                label="Security deposit amount (PKR, refundable)"
                type="number"
                placeholder="200000"
                value={carLoanDetails.vehicle.securityDepositAmount}
                onChange={(v) => patchCarLoanDetails("vehicle", { securityDepositAmount: v })}
              />
              <TextField
                label="Residual value % (RV/balloon module only)"
                type="number"
                placeholder="10"
                value={carLoanDetails.vehicle.residualValuePercent}
                onChange={(v) => patchCarLoanDetails("vehicle", { residualValuePercent: v })}
              />
              <TextField
                label="Residual value amount (PKR — distinct from deposit & down payment)"
                type="number"
                placeholder="450000"
                value={carLoanDetails.vehicle.residualValueAmount}
                onChange={(v) => patchCarLoanDetails("vehicle", { residualValueAmount: v })}
              />
              <TextField
                label="Repayment period (years)"
                type="number"
                placeholder="5"
                value={carLoanDetails.vehicle.repaymentPeriodYears}
                onChange={(v) => patchCarLoanDetails("vehicle", { repaymentPeriodYears: v })}
              />
              <SelectField
                label="Charge recovery method"
                value={carLoanDetails.vehicle.chargeRecoveryMethod}
                onChange={(v) =>
                  patchCarLoanDetails("vehicle", {
                    chargeRecoveryMethod: v as VehicleDetailsFormState["chargeRecoveryMethod"],
                  })
                }
                options={[
                  { value: "amortized_in_rental", label: "Amortized in rental" },
                  { value: "front_loaded", label: "Front-loaded" },
                ]}
              />
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Other assets & existing liabilities">
            <CheckboxField
              label="Applicant owns other assets"
              checked={carLoanDetails.otherAssetsAndLiabilities.otherAssetsOwned}
              onChange={(v) => patchCarLoanDetails("otherAssetsAndLiabilities", { otherAssetsOwned: v })}
            />
            {carLoanDetails.otherAssetsAndLiabilities.otherAssetsOwned && (
              <TextField
                label="Assets description"
                placeholder="Residential plot in DHA Phase 8"
                value={carLoanDetails.otherAssetsAndLiabilities.assetsDescription}
                onChange={(v) => patchCarLoanDetails("otherAssetsAndLiabilities", { assetsDescription: v })}
              />
            )}
            <CheckboxField
              label="Applicant holds a driving license"
              checked={carLoanDetails.otherAssetsAndLiabilities.hasDrivingLicense}
              onChange={(v) => patchCarLoanDetails("otherAssetsAndLiabilities", { hasDrivingLicense: v })}
            />
            {carLoanDetails.otherAssetsAndLiabilities.hasDrivingLicense && (
              <TextField
                label="Driving license number"
                placeholder="LHR-2019-0012345"
                value={carLoanDetails.otherAssetsAndLiabilities.drivingLicenseNumber}
                onChange={(v) => patchCarLoanDetails("otherAssetsAndLiabilities", { drivingLicenseNumber: v })}
              />
            )}

            <div className="mt-1 flex items-center justify-between">
              <p className="text-[10.5px] text-muted">Existing liabilities (leave empty if N/A)</p>
              <button
                type="button"
                onClick={addLiabilityRow}
                className="flex items-center gap-1 rounded-sm border border-border px-2 py-1 text-[10.5px] font-medium text-muted transition-colors hover:border-accent hover:text-accent"
              >
                <Plus size={12} />
                Add liability
              </button>
            </div>

            {carLoanDetails.otherAssetsAndLiabilities.existingLiabilities.map((row, index) => (
              <div key={index} className="rounded-sm border border-border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[10.5px] font-medium text-muted">Liability {index + 1}</span>
                  <button
                    type="button"
                    onClick={() => removeLiabilityRow(index)}
                    className="text-muted transition-colors hover:text-status-denied"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <SelectField
                    label="Type"
                    value={row.type}
                    onChange={(v) => updateLiabilityRow(index, { type: v as LiabilityRowFormState["type"] })}
                    options={[
                      { value: "loan", label: "Loan" },
                      { value: "lease", label: "Lease" },
                      { value: "mortgage", label: "Mortgage" },
                    ]}
                  />
                  <TextField
                    label="Lender name"
                    placeholder="Bank Alfalah"
                    value={row.lenderName}
                    onChange={(v) => updateLiabilityRow(index, { lenderName: v })}
                  />
                  <TextField
                    label="Loan amount (PKR)"
                    type="number"
                    placeholder="800000"
                    value={row.loanAmount}
                    onChange={(v) => updateLiabilityRow(index, { loanAmount: v })}
                  />
                  <TextField
                    label="Period from"
                    type="date"
                    value={row.periodFrom}
                    onChange={(v) => updateLiabilityRow(index, { periodFrom: v })}
                  />
                  <TextField
                    label="Period to"
                    type="date"
                    value={row.periodTo}
                    onChange={(v) => updateLiabilityRow(index, { periodTo: v })}
                  />
                  <TextField
                    label="Outstanding amount (PKR)"
                    type="number"
                    placeholder="350000"
                    value={row.outstandingAmount}
                    onChange={(v) => updateLiabilityRow(index, { outstandingAmount: v })}
                  />
                  <TextField
                    label="Installment amount (PKR)"
                    type="number"
                    placeholder="18000"
                    value={row.installmentAmount}
                    onChange={(v) => updateLiabilityRow(index, { installmentAmount: v })}
                  />
                </div>
              </div>
            ))}
          </CollapsibleSection>

          <CollapsibleSection title="References" subtitle="Exactly two reference blocks">
            {([0, 1] as const).map((index) => (
              <div key={index} className="rounded-sm border border-border p-3">
                <p className="mb-2 text-[10.5px] font-medium text-muted">Reference {index + 1}</p>
                <div className="grid grid-cols-3 gap-3">
                  <TextField
                    label="Name"
                    placeholder="Kamran Sheikh"
                    value={carLoanDetails.references[index].name}
                    onChange={(v) => updateReference(index, { name: v })}
                  />
                  <TextField
                    label="Father / husband name"
                    placeholder="Sheikh Muhammad Iqbal"
                    value={carLoanDetails.references[index].fatherOrHusbandName}
                    onChange={(v) => updateReference(index, { fatherOrHusbandName: v })}
                  />
                  <TextField
                    label="Relationship with applicant"
                    placeholder="Friend"
                    value={carLoanDetails.references[index].relationshipWithApplicant}
                    onChange={(v) => updateReference(index, { relationshipWithApplicant: v })}
                  />
                  <TextField
                    label="CNIC"
                    placeholder="35201-1234567-1"
                    value={carLoanDetails.references[index].cnic}
                    onChange={(v) => updateReference(index, { cnic: v })}
                  />
                  <TextField
                    label="Residential address"
                    placeholder="House 8, Model Town, Lahore"
                    value={carLoanDetails.references[index].residentialAddress}
                    onChange={(v) => updateReference(index, { residentialAddress: v })}
                  />
                  <TextField
                    label="Phone"
                    placeholder="042-111888999"
                    value={carLoanDetails.references[index].phone}
                    onChange={(v) => updateReference(index, { phone: v })}
                  />
                  <TextField
                    label="Cell number"
                    placeholder="0301-2345678"
                    value={carLoanDetails.references[index].cellNumber}
                    onChange={(v) => updateReference(index, { cellNumber: v })}
                  />
                  <TextField
                    label="Business name & address"
                    placeholder="Sheikh Enterprises, 12 Mall Road, Lahore"
                    value={carLoanDetails.references[index].businessNameAndAddress}
                    onChange={(v) => updateReference(index, { businessNameAndAddress: v })}
                  />
                  <TextField
                    label="Business phone"
                    placeholder="042-111999000"
                    value={carLoanDetails.references[index].businessPhone}
                    onChange={(v) => updateReference(index, { businessPhone: v })}
                  />
                  <TextField
                    label="Business fax"
                    placeholder="042-111999001"
                    value={carLoanDetails.references[index].businessFax}
                    onChange={(v) => updateReference(index, { businessFax: v })}
                  />
                </div>
              </div>
            ))}
          </CollapsibleSection>

          <CollapsibleSection title="Acquisition channel" subtitle="Portfolio/reporting metadata only">
            <TextField
              label="How did the applicant hear about this product?"
              placeholder="Walked into a Meezan branch after seeing a newspaper ad"
              value={carLoanDetails.acquisitionChannel.howHeardAboutProduct}
              onChange={(v) => patchCarLoanDetails("acquisitionChannel", { howHeardAboutProduct: v })}
            />
            <div className="grid grid-cols-3 gap-3">
              <TextField
                label="Branch name"
                placeholder="Gulberg Branch, Lahore"
                value={carLoanDetails.acquisitionChannel.branchName}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { branchName: v })}
              />
              <TextField
                label="Sales person name"
                placeholder="Ahmed Raza"
                value={carLoanDetails.acquisitionChannel.salesPersonName}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { salesPersonName: v })}
              />
              <TextField
                label="Sales person code"
                placeholder="SP-1042"
                value={carLoanDetails.acquisitionChannel.salesPersonCode}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { salesPersonCode: v })}
              />
              <TextField
                label="Direct sales person name"
                placeholder="Bilal Khan"
                value={carLoanDetails.acquisitionChannel.directSalesPersonName}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { directSalesPersonName: v })}
              />
              <TextField
                label="Direct sales person code"
                placeholder="DSO-2091"
                value={carLoanDetails.acquisitionChannel.directSalesPersonCode}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { directSalesPersonCode: v })}
              />
              <TextField
                label="Dealer name"
                placeholder="Toyota Sherbanks"
                value={carLoanDetails.acquisitionChannel.dealerName}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { dealerName: v })}
              />
              <TextField
                label="Other"
                placeholder="Referred by an existing customer"
                value={carLoanDetails.acquisitionChannel.other}
                onChange={(v) => patchCarLoanDetails("acquisitionChannel", { other: v })}
              />
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Related party disclosure">
            <CheckboxField
              label="Applicant (or immediate family) is employed at the bank"
              checked={carLoanDetails.relatedParty.hasRelatedPartyAtBank}
              onChange={(v) => patchCarLoanDetails("relatedParty", { hasRelatedPartyAtBank: v })}
            />
            {carLoanDetails.relatedParty.hasRelatedPartyAtBank && (
              <TextField
                label="Relation description"
                placeholder="e.g. spouse works at Meezan Bank, branch ops"
                value={carLoanDetails.relatedParty.relationDescription}
                onChange={(v) => patchCarLoanDetails("relatedParty", { relationDescription: v })}
              />
            )}
          </CollapsibleSection>
        </div>
      )}

      {pipelineStep > 0 && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          {pipelineSteps.map((s) => {
            // pipelineStep never exceeds the last step's number (5), so `pipelineStep > s.step`
            // alone can never be true for that step — it stayed permanently "current" (spinning)
            // even once scoring had actually finished. A step also counts as done once we've
            // reached it and nothing is still loading, not just once we've moved past it.
            const completed = pipelineStep > s.step || (pipelineStep === s.step && !isLoading);
            const current = pipelineStep === s.step && isLoading;
            return (
              <div
                key={s.step}
                className={`flex items-center gap-1.5 text-[11.5px] ${
                  current ? "font-semibold text-accent" : completed ? "text-status-granted" : "text-muted"
                }`}
              >
                {completed ? (
                  <CheckCircle2 size={13} />
                ) : current ? (
                  <RefreshCw size={13} className="animate-spin" />
                ) : (
                  <CircleDashed size={13} />
                )}
                {s.label}
              </div>
            );
          })}
        </div>
      )}

      <Button onClick={onExecuteScoring} disabled={isLoading} className="justify-center">
        {isLoading ? <RefreshCw size={15} className="animate-spin" /> : <Play size={15} />}
        Run underwriting engine
      </Button>
    </Panel>
  );
}
