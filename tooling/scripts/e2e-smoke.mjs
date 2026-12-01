#!/usr/bin/env node
/**
 * End-to-end smoke test for the Docker stack (agent pipeline + observability).
 *
 *   pnpm stack:obs                       # platform + pipeline-crew + observability
 *   node tooling/scripts/e2e-smoke.mjs   # add --chaos to stop/start a holder mid-test
 *
 * Exercises the real services: partner auth -> bank consent (stub OTP on the
 * bank host) -> scoring through platform-core -> pipeline-crew (CrewAI Flow)
 * -> connector-stubs -> providers -> AI Core, then checks the audit hash
 * chain, Tempo traces, Prometheus metrics, Loki logs and Grafana.
 * Exit code 0 = every check passed.
 */
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const PLATFORM = process.env.PLATFORM_URL ?? 'http://localhost:3000';
const BANK = process.env.BANK_URL ?? 'http://localhost:3001';
const TEMPO = process.env.TEMPO_URL ?? 'http://localhost:3200';
const PROM = process.env.PROM_URL ?? 'http://localhost:9090';
const LOKI = process.env.LOKI_URL ?? 'http://localhost:3100';
const GRAFANA = process.env.GRAFANA_URL ?? 'http://localhost:3300';
const CLIENT_ID = process.env.AUTH_CLIENT_ID ?? 'dev-partner';
const CLIENT_SECRET = process.env.AUTH_CLIENT_SECRET ?? 'dev-secret-change-me';
const CHAOS = process.argv.includes('--chaos');
const SKIP_OBS = process.argv.includes('--no-obs');
const LEDGER = process.argv.includes('--ledger');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  - ${detail}` : ''}`);
  return Boolean(ok);
}

async function http(method, url, { body, headers = {}, form } = {}) {
  const init = { method, headers: { ...headers } };
  if (form) {
    init.headers['content-type'] = 'application/x-www-form-urlencoded';
    init.body = new URLSearchParams(form).toString();
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* html / text */
  }
  return { status: res.status, json, text, headers: res.headers };
}

// ── fixtures ────────────────────────────────────────────────────────────────

const PRODUCTS = {
  bnpl: {
    path: 'bnpl',
    customerId: '42101-1234567-1',
    connections: [
      ['banking', 'hbl'],
      ['wallet', 'jazzcash'],
      ['bureau', 'datacheck'],
      ['telco', 'jazz'],
    ],
    extra: { loanContext: { requestedAmountPKR: 150000, declaredMonthlyIncomePKR: 190000, requestedTenureMonths: 12 } },
  },
  car_loan: {
    path: 'car-loan',
    customerId: '42101-1234567-1',
    connections: [
      ['banking', 'hbl'],
      ['bureau', 'datacheck'],
      ['fbr', 'fbr'],
    ],
    extra: {
      vehicleDetails: { vehiclePrice: 4500000, make: 'Toyota', model: 'Corolla Altis', yearOfManufacture: 2024, downPaymentAmount: 900000 },
      loanContext: { requestedAmountPKR: 3600000, declaredMonthlyIncomePKR: 350000, requestedTenureMonths: 48 },
    },
  },
  home_loan: {
    path: 'home-loan',
    customerId: '42101-1234567-1',
    connections: [
      ['banking', 'hbl'],
      ['bureau', 'datacheck'],
      ['fbr', 'fbr'],
      ['utility', 'lesco'],
      ['investment', 'mcb_asset'],
    ],
    extra: {
      propertyDetails: { propertyValue: 25000000, propertyType: 'house', location: 'Lahore', propertyArea: 500, ownershipType: 'freehold' },
      loanContext: { requestedAmountPKR: 20000000, declaredMonthlyIncomePKR: 800000, requestedTenureMonths: 240 },
    },
  },
  sme_lending: {
    path: 'sme-lending',
    customerId: '42101-1234567-1',
    connections: [
      ['banking', 'hbl'],
      ['bureau', 'datacheck'],
      ['fbr', 'fbr'],
      ['ecommerce', 'daraz_merchant'],
      ['utility', 'ssgc'],
    ],
    extra: {
      applicantFinancials: {
        totalAssets: 12000000, currentAssets: 4500000, totalLiabilities: 5200000, currentLiabilities: 2100000,
        shareholderEquity: 6800000, totalRevenue: 44000000, netProfit: 3200000, operatingCashFlow: 4100000,
        arAging: { current: 1200000, days30: 180000, days60: 90000, days90Plus: 45000 },
        apAging: { current: 800000, days30: 120000, days60: 60000, days90Plus: 30000 },
      },
      loanContext: { requestedAmountPKR: 5000000, declaredMonthlyIncomePKR: 1200000, requestedTenureMonths: 60 },
    },
  },
};

// ── helpers ─────────────────────────────────────────────────────────────────

let token;
let staff;
const auth = () => ({ authorization: `Bearer ${token}` });
// Consent endpoints are staff actions (walk-in flow): partner JWT + staff JWT.
const staffAuth = () => ({ ...auth(), 'x-staff-token': staff });

async function grantConsent(customerId, useCase) {
  const created = await http('POST', `${PLATFORM}/v1/consents`, {
    headers: staffAuth(),
    body: {
      customerId,
      institutionId: 'hbl',
      domain: 'banking',
      useCase,
      scopes: ['accounts.read', 'transactions.read', 'loans.read', 'cards.read'],
      purpose: 'credit_assessment',
    },
  });
  if (created.status >= 300) throw new Error(`create consent HTTP ${created.status}: ${created.text.slice(0, 200)}`);
  const id = created.json.id ?? created.json.consentId;
  // Customer approves on the bank host with the stub OTP.
  const allow = await http('POST', `${BANK}/consent/authorize`, { form: { consentId: id, otp: '000000' } });
  if (allow.status >= 300) throw new Error(`bank authorize HTTP ${allow.status}`);
  for (let i = 0; i < 20; i++) {
    const c = await http('GET', `${PLATFORM}/v1/consents/${id}`, { headers: staffAuth() });
    if (c.json?.status === 'granted') return id;
    await sleep(250);
  }
  throw new Error(`consent ${id} never became granted`);
}

async function score(product, { customerId, consentId, correlationId = randomUUID(), loanContext } = {}) {
  const p = PRODUCTS[product];
  const body = {
    customerId: customerId ?? p.customerId,
    dataHolderConnections: p.connections.map(([domain, institutionId]) => ({ domain, institutionId })),
    ...p.extra,
    ...(loanContext ? { loanContext } : {}),
    ...(consentId ? { consents: [{ consentId, institutionId: 'hbl' }] } : {}),
  };
  const res = await http('POST', `${PLATFORM}/v1/scoring/${p.path}`, {
    headers: { ...auth(), 'x-correlation-id': correlationId },
    body,
  });
  return { ...res, correlationId };
}

async function staffToken() {
  const login = () =>
    http('POST', `${PLATFORM}/v1/staff-auth/login`, { body: { email: 'ops.admin@gallio.dev', password: 'dev-staff-password' } });
  let res = await login();
  if (res.status >= 300) {
    // Dev staff accounts are seeded on demand (same script as `pnpm seed:staff`).
    try {
      execSync('docker exec gallio-platform-core node dist/staff-auth/seed-staff-users.js', { stdio: 'ignore' });
    } catch {
      /* not running in Docker */
    }
    res = await login();
  }
  return res.json?.accessToken;
}

function composeContainer(service) {
  try {
    return execSync(`docker ps --filter "label=com.docker.compose.service=${service}" --format "{{.Names}}"`)
      .toString()
      .trim()
      .split('\n')[0];
  } catch {
    return '';
  }
}

// ── scenarios ───────────────────────────────────────────────────────────────

async function main() {
  console.log(`Gallios e2e smoke  platform=${PLATFORM}\n`);

  const health = await http('GET', `${PLATFORM}/v1/health`).catch(() => ({ status: 0 }));
  check('platform-core is up', health.status === 200, `HTTP ${health.status}`);

  const tok = await http('POST', `${PLATFORM}/v1/auth/token`, { body: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET } });
  token = tok.json?.accessToken;
  if (!check('partner JWT issued', Boolean(token), `HTTP ${tok.status}`)) return;
  staff = await staffToken();
  if (!check('staff JWT issued (seeded on demand)', Boolean(staff))) return;

  const agents = await http('GET', `${PLATFORM}/v1/pipeline/agents`, { headers: auth() });
  check('pipeline agent registry (9 agents)', agents.status === 200 && agents.json?.length === 9, `HTTP ${agents.status}, ${agents.json?.length ?? 0} agents`);

  // 1. Every product end to end
  const traced = [];
  for (const product of Object.keys(PRODUCTS)) {
    try {
      const consentId = await grantConsent(PRODUCTS[product].customerId, product);
      const r = await score(product, { consentId });
      const ra = r.json?.riskAssessment ?? {};
      const scoreVal = ra.creditScore ?? ra.smeCreditScore;
      const ok = r.status === 201 && ['completed', 'manual_review'].includes(r.json?.pipeline?.status) && ra.riskSegment;
      check(
        `${product}: scored through the agent pipeline`,
        ok,
        `HTTP ${r.status} status=${r.json?.pipeline?.status} segment=${ra.riskSegment} score=${scoreVal} reason=${r.json?.reason}` +
          (r.json?.pipeline?.manualReviewReasons?.length ? ` review=${r.json.pipeline.manualReviewReasons.join(',')}` : '') +
          (r.status >= 300 ? ` body=${r.text.slice(0, 200)}` : ''),
      );
      check(
        `${product}: trace id = correlation id`,
        r.json?.pipeline?.traceId === r.correlationId.replace(/-/g, ''),
        `traceId=${r.json?.pipeline?.traceId}`,
      );
      if (ok) traced.push(r);
    } catch (err) {
      check(`${product}: scored through the agent pipeline`, false, err.message);
    }
  }

  // 2. Idempotent replay of a finished application
  if (traced[0]) {
    const first = traced[0];
    const again = await http('POST', `${PLATFORM}/v1/scoring/bnpl`, {
      headers: { ...auth(), 'x-correlation-id': first.correlationId },
      body: {
        customerId: PRODUCTS.bnpl.customerId,
        dataHolderConnections: PRODUCTS.bnpl.connections.map(([domain, institutionId]) => ({ domain, institutionId })),
        consents: [{ consentId: 'already-used', institutionId: 'hbl' }],
        ...PRODUCTS.bnpl.extra,
      },
    });
    check(
      'replaying a finished application returns the stored decision',
      again.status === 201 && JSON.stringify(again.json?.riskAssessment) === JSON.stringify(first.json?.riskAssessment),
      `HTTP ${again.status}`,
    );
  }

  // 3. Consent hard stops (AI Core never called)
  const noConsent = await score('bnpl', {});
  check('no consent -> 400 CONSENT_REQUIRED', noConsent.status === 400 && noConsent.json?.error?.code === 'CONSENT_REQUIRED', `HTTP ${noConsent.status} ${noConsent.json?.error?.code ?? ''}`);

  try {
    const revokedId = await grantConsent(PRODUCTS.bnpl.customerId, 'bnpl');
    const rv = await http('POST', `${PLATFORM}/v1/consents/${revokedId}/revoke`, { headers: staffAuth() });
    if (rv.status >= 300) throw new Error(`revoke HTTP ${rv.status}`);
    const revoked = await score('bnpl', { consentId: revokedId });
    check('revoked consent -> 400 CONSENT_REQUIRED', revoked.status === 400 && revoked.json?.error?.code === 'CONSENT_REQUIRED', `HTTP ${revoked.status} ${(revoked.json?.error?.message ?? '').slice(0, 80)}`);
  } catch (err) {
    check('revoked consent -> 400 CONSENT_REQUIRED', false, err.message);
  }

  // 4. Compliance hard stops
  try {
    const consentId = await grantConsent(PRODUCTS.bnpl.customerId, 'bnpl');
    const limit = await score('bnpl', {
      consentId,
      loanContext: { requestedAmountPKR: 9000000, declaredMonthlyIncomePKR: 190000, requestedTenureMonths: 12 },
    });
    check(
      'BNPL above product limit -> declined by compliance (policy_limit_exceeded)',
      limit.status === 201 && limit.json?.riskAssessment?.riskSegment === 'declined' && limit.json?.reason === 'policy_limit_exceeded',
      `HTTP ${limit.status} reason=${limit.json?.reason}`,
    );
  } catch (err) {
    check('BNPL above product limit -> declined by compliance', false, err.message);
  }
  try {
    const sanctioned = '99999-9999999-9';
    const consentId = await grantConsent(sanctioned, 'bnpl');
    const hit = await score('bnpl', { customerId: sanctioned, consentId });
    check(
      'sanctioned applicant -> declined (sanctions_hit), AI Core skipped',
      hit.status === 201 && hit.json?.reason === 'sanctions_hit' && hit.json?.pipeline?.status === 'halted',
      `HTTP ${hit.status} reason=${hit.json?.reason} status=${hit.json?.pipeline?.status}`,
    );
  } catch (err) {
    check('sanctioned applicant -> declined', false, err.message);
  }

  // 5. Failure injection: a data holder dies mid-flow
  if (CHAOS) {
    const telco = composeContainer('tel001-server');
    if (!check('chaos: found telco:jazz container', Boolean(telco), telco)) {
      /* skip */
    } else {
      execSync(`docker stop ${telco}`, { stdio: 'ignore' });
      try {
        const consentId = await grantConsent(PRODUCTS.bnpl.customerId, 'bnpl');
        const r = await score('bnpl', { consentId });
        check(
          'chaos: holder down -> retried, scored, routed to manual review',
          r.status === 201 && r.json?.pipeline?.status === 'manual_review' && (r.json?.pipeline?.manualReviewReasons ?? []).includes('SOURCE_UNAVAILABLE:telco'),
          `HTTP ${r.status} status=${r.json?.pipeline?.status} reasons=${(r.json?.pipeline?.manualReviewReasons ?? []).join(',')}`,
        );
      } catch (err) {
        check('chaos: holder down -> manual review', false, err.message);
      } finally {
        execSync(`docker start ${telco}`, { stdio: 'ignore' });
      }
    }
  }

  // 6. Pipeline + audit endpoints
  if (traced[0]) {
    const id = traced[0].correlationId;
    const app = await http('GET', `${PLATFORM}/v1/pipeline/applications/${id}`, { headers: auth() });
    const steps = (app.json?.result?.steps ?? []).map((s) => s.step);
    check('application status endpoint lists every agent step', app.status === 200 && steps.includes('routing') && steps.includes('consent'), steps.join('>'));
    const trail = await http('GET', `${PLATFORM}/v1/pipeline/applications/${id}/audit`, { headers: auth() });
    const types = (trail.json?.events ?? []).map((e) => e.event_type);
    check('audit trail ends with SCORE_ISSUED', types.at(-1) === 'SCORE_ISSUED', types.join(','));
    const pii = JSON.stringify(trail.json ?? {}).includes(PRODUCTS.bnpl.customerId);
    check('audit trail holds no customer id', !pii);
  }
  const verify = await http('GET', `${PLATFORM}/v1/pipeline/audit/verify`, { headers: auth() });
  check('audit hash chain verifies', verify.json?.valid === true, `checked=${verify.json?.checked} first_invalid=${verify.json?.first_invalid_sequence}`);

  // 7. Blockchain ledger (docker-compose.ledger.yml)
  if (LEDGER && traced[0]) {
    const st = await http('GET', `${PLATFORM}/v1/audit/ledger`, { headers: auth() });
    check(
      'ledger: batch mode, contract deployed, node connected',
      st.json?.mode === 'batch' && st.json?.chain?.connected && Boolean(st.json?.chain?.contract),
      `mode=${st.json?.mode} contract=${st.json?.chain?.contract} block=${st.json?.chain?.block}`,
    );
    const trail = await http('GET', `${PLATFORM}/v1/audit/applications/${traced[0].correlationId}/trail`, { headers: auth() });
    const ev = (trail.json?.events ?? []).find((e) => e.event_type === 'SCORE_ISSUED');
    let v = null;
    for (let i = 0; ev && i < 40; i++) {
      // the anchor worker cuts a batch after LEDGER_BATCH_INTERVAL_S (30 s default)
      v = (await http('GET', `${PLATFORM}/v1/audit/verify/${ev.event_id}`, { headers: auth() })).json;
      if (v?.status === 'verified') break;
      await sleep(2000);
    }
    check(
      'ledger: SCORE_ISSUED anchored and verified by the contract',
      v?.status === 'verified' && v?.checks?.onchain === true && /^0x/.test(v?.tx_hash ?? ''),
      `status=${v?.status} tx=${(v?.tx_hash ?? '').slice(0, 14)} block=${v?.block_number}`,
    );
    if (ev && v?.status === 'verified') {
      const psql = (sql) =>
        execSync(`docker exec gallio-postgres psql -U ${process.env.PLATFORM_DB_USER ?? 'platform'} -d platform_core_db -tAc "${sql}"`).toString().trim();
      try {
        // Keep only the original JSON value of one key: safe to pass back through shell quoting.
        const orig = psql(`select metadata->>'score' from pipeline_audit_events where event_id='${ev.event_id}'`);
        psql(`update pipeline_audit_events set metadata = jsonb_set(metadata,'{score}','999') where event_id='${ev.event_id}'`);
        const bad = (await http('GET', `${PLATFORM}/v1/audit/verify/${ev.event_id}`, { headers: auth() })).json;
        const led = (await http('GET', `${PLATFORM}/v1/audit/ledger/verify`, { headers: auth() })).json;
        psql(`update pipeline_audit_events set metadata = jsonb_set(metadata,'{score}','${Number(orig)}') where event_id='${ev.event_id}'`);
        const good = (await http('GET', `${PLATFORM}/v1/audit/verify/${ev.event_id}`, { headers: auth() })).json;
        check('ledger: forged score detected (red) and restored row verifies (green)', bad?.status === 'mismatch' && good?.status === 'verified', `tampered=${bad?.status}/${bad?.reason} restored=${good?.status}`);
        check('ledger: batch-level verify flags the tampered batch', led?.valid === false && (led?.tampered ?? []).length >= 1, `problem=${led?.tampered?.[0]?.problem}`);
        check(
          'ledger: tamper alert published on-chain by the AUDITOR',
          bad?.alert?.status === 'raised' && /^0x/.test(bad?.alert?.tx_hash ?? ''),
          `alert=${bad?.alert?.status} tx=${(bad?.alert?.tx_hash ?? '').slice(0, 14)}`,
        );
        const alerts = (await http('GET', `${PLATFORM}/v1/audit/ledger/alerts`, { headers: auth() })).json ?? [];
        check('ledger: alert listed for the ledger explorer', alerts.some((a) => a.event_id === ev.event_id && a.status === 'raised'), `${alerts.length} alert(s)`);
      } catch (err) {
        check('ledger: tamper test', false, err.message.slice(0, 120));
      }
    }
    let models = null;
    for (let i = 0; i < 30; i++) {
      models = (await http('GET', `${PLATFORM}/v1/models`, { headers: auth() })).json?.models ?? [];
      if (models.length === 4 && models.every((m) => m.registration?.anchored)) break;
      await sleep(2000);
    }
    check(
      'model registry: 4 models intact, registered and anchored on-chain',
      models?.length === 4 && models.every((m) => m.intact && m.registration?.anchored),
      (models ?? []).map((m) => `${m.model_variant}:${m.intact ? 'intact' : 'TAMPERED'}/${m.registration?.anchored ? 'anchored' : 'pending'}`).join(' '),
    );
    const lv = (await http('GET', `${PLATFORM}/v1/audit/ledger/verify`, { headers: auth() })).json;
    check('ledger: every anchored batch matches the chain', lv?.valid === true, `batches=${lv?.batches_checked}`);
  }

  // 8. Observability
  if (!SKIP_OBS && traced.length) {
    await sleep(12000); // batch exporters + collector + Tempo ingestion
    const tid = traced[0].json.pipeline.traceId;
    const t = await http('GET', `${TEMPO}/api/traces/${tid}`).catch(() => ({ status: 0 }));
    const services = new Set();
    for (const b of t.json?.batches ?? t.json?.resourceSpans ?? []) {
      for (const a of b.resource?.attributes ?? []) if (a.key === 'service.name') services.add(a.value.stringValue);
    }
    const want = ['platform-core', 'pipeline-crew', 'connector-stubs', 'ai-core'];
    check('Tempo: one trace spans all four services', want.every((s) => services.has(s)), `HTTP ${t.status} services=${[...services].join(',')}`);

    const q = async (expr) => (await http('GET', `${PROM}/api/v1/query?query=${encodeURIComponent(expr)}`)).json?.data?.result ?? [];
    check('Prometheus: pipeline runs recorded', (await q('sum(gallio_pipeline_runs_total)')).length > 0);
    check('Prometheus: AI Core decisions recorded', (await q('sum(gallio_ai_core_decisions_total)')).length > 0);
    check('Prometheus: platform-core OTel metrics via collector', (await q('sum(otel_gallio_scoring_requests_total)')).length > 0);
    const targets = (await http('GET', `${PROM}/api/v1/targets`)).json?.data?.activeTargets ?? [];
    const down = targets.filter((x) => x.health !== 'up').map((x) => x.labels.job);
    check('Prometheus: all scrape targets up', targets.length > 0 && down.length === 0, down.length ? `down=${down.join(',')}` : `${targets.length} up`);

    const now = Date.now() * 1e6;
    const lq = `{service="pipeline-crew"} | trace_id="${tid}"`;
    const logs = await http('GET', `${LOKI}/loki/api/v1/query_range?query=${encodeURIComponent(lq)}&start=${now - 15 * 60e9}&end=${now}&limit=200`).catch(() => ({ status: 0 }));
    const lines = (logs.json?.data?.result ?? []).reduce((n, s) => n + s.values.length, 0);
    check('Loki: pipeline logs searchable by trace_id', lines > 0, `${lines} lines`);

    const dash = await http('GET', `${GRAFANA}/api/search?tag=gallio`).catch(() => ({ status: 0 }));
    check('Grafana: four Gallio dashboards provisioned', Array.isArray(dash.json) && dash.json.length === 4, `${dash.json?.length ?? 0} dashboards`);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
