// apps/gallio-web/lib/applications.ts — applications captured at intake.
//
// Live mode stores them in platform-core (POST/GET /v1/applications, staff-authenticated). Mock mode keeps them in this
// browser's localStorage so the intake flow works end to end with no backend (the Vercel demo); they are then visible
// only on that browser. Either way they surface in the queue and open as a case, via applicationToCaseDetail.
import { fetchJwtToken } from './api';
import { standardChecklist } from './mock/caseFactory';
import { maskCnic, maskPhone } from './mock/identities';
import { isMockMode } from './mockBackend';
import { getStaffSession } from './session';
import { buildCreateRequest, productInfo } from './intake/products';
import { netMonthlyIncome } from './intake/validation';
import type { IntakeFormState } from './intake/types';
import type { BackendUseCase, CaseDetail, CaseStatus, CaseSummary, DocumentItem, ProductDetails, Segment } from './types/case';

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || 'http://localhost:3000';
const LOCAL_KEY = 'gallio.applications.v1';

export interface ApplicationRecord {
  id: string;
  reference: string;
  useCase: BackendUseCase;
  status: CaseStatus;
  applicantName: string;
  customerId: string;
  segment: Segment;
  amountPKR: number;
  tenureMonths: number;
  assignedTo: string | null;
  createdByName: string;
  payload: { form: IntakeFormState; productDetails: ProductDetails };
  createdAt: string;
  updatedAt: string;
}

// ── mock mode: this browser only ────────────────────────────────────────────────────────────────────────────────
function readLocal(): ApplicationRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as ApplicationRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(records: ApplicationRecord[]): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(records));
  } catch {
    // Storage can be unavailable (private window, blocked site data): the application is then simply not kept.
  }
}

function createLocal(request: ReturnType<typeof buildCreateRequest>): ApplicationRecord {
  const existing = readLocal();
  const now = new Date().toISOString();
  const staff = getStaffSession()?.staff.displayName ?? 'Staff';
  const record: ApplicationRecord = {
    id: crypto.randomUUID(),
    reference: `APP-${new Date().getFullYear()}-${String(1001 + existing.length).padStart(5, '0')}`,
    useCase: request.useCase,
    status: 'new',
    applicantName: request.applicantName,
    customerId: request.customerId,
    segment: request.segment as Segment,
    amountPKR: request.amountPKR,
    tenureMonths: request.tenureMonths,
    assignedTo: staff,
    createdByName: staff,
    payload: request.payload as ApplicationRecord['payload'],
    createdAt: now,
    updatedAt: now,
  };
  writeLocal([record, ...existing]);
  return record;
}

// ── live mode: platform-core ────────────────────────────────────────────────────────────────────────────────────
async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await fetchJwtToken();
  const session = getStaffSession();
  return fetch(`${PLATFORM_CORE_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(session ? { 'x-staff-token': session.accessToken } : {}),
    },
  });
}

async function failure(response: Response, what: string): Promise<Error> {
  const body = await response.json().catch(() => null);
  const detail = body?.error?.message ?? body?.message;
  return new Error(detail ? `${what}: ${Array.isArray(detail) ? detail.join(', ') : detail}` : `${what} (${response.status})`);
}

export async function createApplication(form: IntakeFormState): Promise<ApplicationRecord> {
  const request = buildCreateRequest(form);
  if (isMockMode()) return createLocal(request);
  const response = await authedFetch('/v1/applications', { method: 'POST', body: JSON.stringify(request) });
  if (!response.ok) throw await failure(response, 'Could not save the application');
  return response.json();
}

export async function listApplications(): Promise<ApplicationRecord[]> {
  if (isMockMode()) return readLocal();
  const response = await authedFetch('/v1/applications');
  if (!response.ok) throw await failure(response, 'Could not load applications');
  return response.json();
}

export async function getApplication(idOrReference: string): Promise<ApplicationRecord | null> {
  if (isMockMode()) return readLocal().find((r) => r.reference === idOrReference || r.id === idOrReference) ?? null;
  const response = await authedFetch(`/v1/applications/${encodeURIComponent(idOrReference)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw await failure(response, 'Could not load the application');
  return response.json();
}

// ── mapping to what the queue and the case page render ──────────────────────────────────────────────────────────
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function applicationToCaseDetail(record: ApplicationRecord): CaseDetail {
  const form = record.payload.form;
  const documents: DocumentItem[] = form.documents.map((d) => ({
    id: slug(d.name),
    name: d.name,
    status: d.fileName ? 'uploaded' : 'missing',
    ...(d.fileName ? { uploadedBy: 'Staff', uploadedAt: record.createdAt } : {}),
  }));
  const uploaded = documents.filter((d) => d.status !== 'missing').length;
  const status = record.status;

  return {
    id: record.reference,
    applicant: {
      id: record.id,
      fullName: record.applicantName,
      cnicMasked: maskCnic(form.cnic),
      cnicFull: form.cnic,
      dateOfBirth: form.dateOfBirth,
      phoneMasked: maskPhone(form.phone),
      phoneFull: form.phone,
      email: form.email || undefined,
    },
    product: productInfo(record.useCase)?.label ?? record.useCase,
    segment: record.segment,
    amountPKR: record.amountPKR,
    tenureMonths: record.tenureMonths,
    pricing: form.pricingType === 'floating' ? 'Floating' : 'Fixed',
    status,
    assignedTo: record.assignedTo,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    backendUseCase: record.useCase,
    declaredMonthlyIncomePKR: netMonthlyIncome(form),
    scoringCustomerId: record.customerId,
    productDetails: record.payload.productDetails,
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 0, total: 1 },
      bankDataReceived: status !== 'new' && status !== 'awaiting_consent',
      bureauReceived: status !== 'new' && status !== 'awaiting_consent',
      documentsVerified: { done: uploaded, total: documents.length },
      recommendationReady: status === 'scored' || status === 'referred' || status === 'decided',
      decisionRecorded: status === 'decided',
    }),
    consents: [],
    bankData: null,
    bureau: null,
    documents,
    decision: null,
    audit: [
      {
        id: 'ev-created',
        type: 'application_created',
        at: record.createdAt,
        actor: record.createdByName,
        detail: `Application ${record.reference} created for ${productInfo(record.useCase)?.label ?? record.useCase}`,
      },
    ],
    degradedDomains: [],
  };
}

const DAY_MS = 86_400_000;

export function applicationToSummary(record: ApplicationRecord): CaseSummary {
  const detail = applicationToCaseDetail(record);
  return {
    id: detail.id,
    applicantName: detail.applicant.fullName,
    cnicMasked: detail.applicant.cnicMasked,
    product: detail.product,
    segment: detail.segment,
    amountPKR: detail.amountPKR,
    tenureMonths: detail.tenureMonths,
    recommendation: 'refer',
    awaitingScoring: record.status === 'new' || record.status === 'awaiting_consent',
    decided: record.status === 'decided',
    checklistProgress: { done: detail.checklist.filter((c) => c.state === 'done').length, total: 7 },
    ageDays: Math.max(0, Math.floor((Date.now() - new Date(record.createdAt).getTime()) / DAY_MS)),
    assignedTo: detail.assignedTo,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}
