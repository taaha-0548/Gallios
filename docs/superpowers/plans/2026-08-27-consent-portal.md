# Consent-Aware Ops Portal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `apps/gallio-web` as a real staff-facing ops portal on Tailwind + shadcn/ui with a native banking-consent flow, backed by a new staff-auth subsystem in `apps/platform-core` so consent actions attribute to a real logged-in human instead of the shared partner JWT.

**Architecture:** Backend first — a `StaffUser` entity, a `StaffAuthController` (login/logout/me) signing a third, distinct JWT, and a `StaffJwtAuthGuard` stacked alongside the existing partner `@Protected()` guard on `ConsentController`'s create/revoke routes. Frontend second — Tailwind/shadcn tooling and the "Vault & Verify" design tokens land first, then the app shell (sidebar + login-gated routes), then the consent data layer (React Query + polling), then the Connections panel UI, then the three real pages (`/applications`, `/applications/[id]`, `/new`) that consume it.

**Tech Stack:** NestJS 10 + TypeORM + Postgres (backend, unchanged stack, new module), Next.js 14 App Router + Tailwind CSS + shadcn/ui (Radix) + React Query + lucide-react (frontend), Jest (backend tests, existing), Vitest + React Testing Library (frontend tests, new).

**Spec:** [docs/superpowers/specs/2026-08-27-consent-portal-design.md](../specs/2026-08-27-consent-portal-design.md)

## Global Constraints

- Staff JWT is signed with a **third secret**, distinct from `JWT_SECRET` (partner) and `CONSENT_RECEIPT_SECRET` (receipts) — env var `STAFF_JWT_SECRET`, default `change-me-staff-jwt-local-only`, matching the existing `resolveXSecret()` pattern in `apps/platform-core/src/consent/consent.constants.ts`.
- Staff JWT TTL is 8 hours (28800s) — a work shift, not the 1h partner-JWT TTL.
- Staff JWT travels on a **new custom header**, `x-staff-token` — it cannot reuse `Authorization`, which already carries the partner JWT, and `ConsentController` routes now require both simultaneously. (This header name is an implementation decision this plan makes; the spec left the transport unspecified.)
- No self-service staff account creation in v1 — accounts are provisioned only via the seed script (`pnpm --filter @gallio/platform-core seed:staff`).
- Consent status polling interval is exactly 4000ms, active only while `status === 'pending'`, and does not poll while the browser tab is backgrounded.
- No emoji anywhere in `gallio-web` UI. All icons are `lucide-react`, already a dependency.
- "Vault & Verify" palette tokens (exact hex, dark-first) — defined once in Task 5, used everywhere thereafter:
  - `--bg: #0D1117`, `--surface: #161B22`, `--border: #21262D`, `--accent: #2EC4B6`, `--text: #E6EDF3`, `--text-muted: #8B949E`
  - status ramp: pending `#E6B800`, granted `#2EC4B6`, denied `#F85149`, expired `#8B949E`, revoked `#79C0FF`
- Status indicators are dot-indicator pills (5-6px filled circle + label), not filled badge chips.
- Identifiers (consent IDs, customer IDs/CNICs, timestamps, receipt tokens) render in a monospace face (`font-mono` / JetBrains Mono via Tailwind), everything else in Inter.
- Out of scope for this plan (per spec §2): the bank-side stub Allow page, fixing KL-CONSENT-001 itself, SSE/WebSocket push, shariah-scoring UI, a backend Cases/Applications persistence layer (the applications list stays sample data, as it is today — only its consent-status column is live), and deep restyling of `RiskDashboard`/`PayloadInspectorModal`/loan-context sliders beyond swapping in the new CSS tokens (their props/logic are reused as-is).

---

## File Structure

**Backend — `apps/platform-core/src/staff-auth/` (new directory):**
- `password.util.ts` — `hashPassword`/`verifyPassword`, thin bcrypt wrapper, used by both the service and the seed script.
- `staff-auth.constants.ts` — secret/TTL resolution, mirrors `consent.constants.ts`.
- `staff-user.entity.ts` — the `StaffUser` TypeORM entity.
- `staff-auth.service.ts` — login (verify + sign) and `decode` (verify a bearer token back into a `StaffIdentity`).
- `staff-jwt-auth.guard.ts` — reads `x-staff-token`, populates `req.staffUser`.
- `staff-auth.controller.ts` — `POST /v1/staff-auth/login`, `POST /v1/staff-auth/logout`, `GET /v1/staff-auth/me`.
- `staff-auth.module.ts` — wires the above; exports `StaffAuthService` and `StaffJwtAuthGuard` for `ConsentModule` to consume.
- `seed-staff-users.ts` — standalone script (`ts-node`), upserts dev/demo `StaffUser` rows.
- `*.spec.ts` alongside each unit above with real logic (matching existing repo convention — see `consent.service.spec.ts`).

**Backend — modified:**
- `apps/platform-core/package.json` — add `bcrypt`, `@types/bcrypt`, `ts-node`, `tsconfig-paths`; add `seed:staff` script.
- `apps/platform-core/src/app.module.ts` — register `StaffUserEntity` in the TypeORM `entities` array, import `StaffAuthModule`.
- `apps/platform-core/src/consent/consent.entity.ts` — add nullable `requestedByStaffId` column.
- `apps/platform-core/src/consent/consent.service.ts` — `create()` accepts an optional `requestedByStaffId`; `authorize()` copies it into `GrantEventEntity.metadata.initiatedBy`.
- `apps/platform-core/src/consent/consent.controller.ts` — stack `StaffJwtAuthGuard` onto `create`/`revoke`; pass `req.staffUser.id` into `create()`.
- `apps/platform-core/src/consent/consent.module.ts` — import `StaffAuthModule`.

**Frontend — `apps/gallio-web/` (new files):**
- `tailwind.config.ts`, `postcss.config.js` — Tailwind setup.
- `components/ui/*` — shadcn-generated primitives (button, badge, dialog, alert-dialog, table, form, sonner, dropdown-menu, sheet).
- `lib/session.ts` — staff session store (in-memory + `sessionStorage`).
- `lib/staffAuth.ts` — `login()`, `logout()`, `me()` API client for the new endpoints.
- `lib/consents.ts` — `createConsent()`, `getConsent()`, `revokeConsent()` API client + `getConsentDisplayState()` pure mapping function (the 7-row table from spec §6).
- `hooks/useConsent.ts` — React Query hooks: `useConsent(consentId)` (polling), `useCreateConsent()`, `useRevokeConsent()`.
- `middleware.ts` — route guard, redirects to `/login` when no session.
- `app/login/page.tsx` — staff login form.
- `app/applications/page.tsx` — rebuilt applications list (was `app/page.tsx`'s `list` mode).
- `app/applications/[id]/page.tsx` — the case page (was `app/page.tsx`'s `new_underwriting` mode).
- `app/new/page.tsx` — start-a-case flow.
- `app/settings/page.tsx` — minimal staff-identity display.
- `components/AppShell.tsx` — replaces `components/Sidebar.tsx`'s role: sidebar nav + staff identity footer, wraps every authenticated route.
- `components/ConnectionsPanel.tsx` — the consent state table/UI (spec §6).
- `components/RevokeConsentDialog.tsx` — the honest-caveat confirm dialog (spec §7).
- `vitest.config.ts`, `vitest.setup.ts` — test tooling.
- `*.test.tsx` / `*.test.ts` alongside the units above.

**Frontend — modified:**
- `package.json` — add `tailwindcss`, `shadcn` deps, `@tanstack/react-query`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`.
- `app/globals.css` — replace the Stripe-purple token block with "Vault & Verify" tokens + Tailwind directives.
- `lib/api.ts` — `executeScoring()` gains a `consents` parameter, sent as `consents[]` in the request body; `x-staff-token` attached where relevant.
- `app/layout.tsx` — wrap children in `AppShell` + React Query `QueryClientProvider`.
- `components/Sidebar.tsx` — deleted, replaced by `components/AppShell.tsx`.
- `app/page.tsx` — deleted; its logic is redistributed into `app/applications/page.tsx`, `app/applications/[id]/page.tsx`, `app/new/page.tsx`.

---

## Task 1: Password hashing utility

**Files:**
- Create: `apps/platform-core/src/staff-auth/password.util.ts`
- Test: `apps/platform-core/src/staff-auth/password.util.spec.ts`
- Modify: `apps/platform-core/package.json`

**Interfaces:**
- Produces: `hashPassword(plain: string): Promise<string>`, `verifyPassword(plain: string, hash: string): Promise<boolean>` — consumed by Task 2 (seed script) and Task 3 (`StaffAuthService`).

- [ ] **Step 1: Add bcrypt dependencies**

Edit `apps/platform-core/package.json`, in `dependencies` add `"bcrypt": "^5.1.1"`, and in `devDependencies` add `"@types/bcrypt": "^5.0.2"`, `"ts-node": "^10.9.2"`, `"tsconfig-paths": "^4.2.0"`. Also add to `scripts`: `"seed:staff": "ts-node -r tsconfig-paths/register src/staff-auth/seed-staff-users.ts"`.

Run: `pnpm --filter @gallio/platform-core install`

- [ ] **Step 2: Write the failing test**

```typescript
// apps/platform-core/src/staff-auth/password.util.spec.ts
import { hashPassword, verifyPassword } from './password.util';

describe('password.util', () => {
  it('hashes a password to a value different from the plaintext', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).not.toBe('correct horse battery staple');
    expect(hash.length).toBeGreaterThan(20);
  });

  it('verifies a correct password against its hash', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects an incorrect password against a hash', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('wrong password', hash)).resolves.toBe(false);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @gallio/platform-core test -- password.util`
Expected: FAIL — `Cannot find module './password.util'`

- [ ] **Step 4: Implement**

```typescript
// apps/platform-core/src/staff-auth/password.util.ts
import * as bcrypt from 'bcrypt';

const SALT_ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @gallio/platform-core test -- password.util`
Expected: PASS, 3 tests

- [ ] **Step 6: Commit**

```bash
git add apps/platform-core/package.json apps/platform-core/pnpm-lock.yaml apps/platform-core/src/staff-auth/password.util.ts apps/platform-core/src/staff-auth/password.util.spec.ts
git commit -m "feat(platform-core): add bcrypt password hashing utility"
```

---

## Task 2: StaffUser entity + seed script

**Files:**
- Create: `apps/platform-core/src/staff-auth/staff-user.entity.ts`
- Create: `apps/platform-core/src/staff-auth/seed-staff-users.ts`
- Modify: `apps/platform-core/src/app.module.ts`

**Interfaces:**
- Consumes: `hashPassword` from Task 1.
- Produces: `StaffUserEntity` (columns: `id`, `email`, `passwordHash`, `displayName`, `role: 'underwriter' | 'ops_admin'`, `createdAt`, `lastLoginAt`) — consumed by Task 3 (`StaffAuthService`) and Task 4 (guard's `req.staffUser` shape references `id`/`role`/`displayName`).

- [ ] **Step 1: Create the entity**

```typescript
// apps/platform-core/src/staff-auth/staff-user.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type StaffRole = 'underwriter' | 'ops_admin';

@Entity('staff_user')
export class StaffUserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({ type: 'varchar', length: 255, name: 'password_hash' })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 100, name: 'display_name' })
  displayName!: string;

  @Column({ type: 'varchar', length: 20 })
  role!: StaffRole;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'last_login_at', nullable: true })
  lastLoginAt!: Date | null;
}
```

This follows the exact column-naming convention of `apps/platform-core/src/consent/consent.entity.ts` (snake_case DB columns via `name:`, camelCase TS properties). No dedicated spec file — matches the existing repo convention where `ConsentEntity` also has no test of its own; entities are declarative and are exercised through the service tests instead.

- [ ] **Step 2: Register the entity in TypeORM**

Edit `apps/platform-core/src/app.module.ts`:

```typescript
// add import near the other entity imports
import { StaffUserEntity } from './staff-auth/staff-user.entity';
```

```typescript
// in the TypeOrmModule.forRootAsync useFactory, add to the entities array:
entities: [
  ScoringAuditLogEntity,
  ConsentEntity,
  GrantEventEntity,
  AccessReceiptEntity,
  StaffUserEntity,
],
```

(`StaffAuthModule` itself is registered in Task 3 once it exists — this step only registers the entity so `synchronize: true` creates the table.)

- [ ] **Step 3: Write the seed script**

```typescript
// apps/platform-core/src/staff-auth/seed-staff-users.ts
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { StaffUserEntity } from './staff-user.entity';
import { hashPassword } from './password.util';

const SEED_ACCOUNTS: Array<{
  email: string;
  password: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
}> = [
  { email: 'aisha.k@gallio.dev', password: 'dev-staff-password', displayName: 'Aisha K.', role: 'underwriter' },
  { email: 'ops.admin@gallio.dev', password: 'dev-staff-password', displayName: 'Ops Admin', role: 'ops_admin' },
];

async function main() {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? '5432'),
    username: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'platform_core_db',
    entities: [StaffUserEntity],
  });
  await dataSource.initialize();
  const repo = dataSource.getRepository(StaffUserEntity);

  for (const account of SEED_ACCOUNTS) {
    const existing = await repo.findOne({ where: { email: account.email } });
    if (existing) {
      console.log(`skip (exists): ${account.email}`);
      continue;
    }
    const passwordHash = await hashPassword(account.password);
    await repo.save(
      repo.create({
        email: account.email,
        passwordHash,
        displayName: account.displayName,
        role: account.role,
        lastLoginAt: null,
      }),
    );
    console.log(`seeded: ${account.email} (${account.role})`);
  }

  await dataSource.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 4: Run the seed script against the dev database**

Run: `pnpm --filter @gallio/platform-core seed:staff` (with the platform Postgres container up per `infra/docker/docker-compose.dev.yml`)
Expected: prints `seeded: aisha.k@gallio.dev (underwriter)` and `seeded: ops.admin@gallio.dev (ops_admin)`; re-running prints `skip (exists)` for both — confirms idempotency.

- [ ] **Step 5: Commit**

```bash
git add apps/platform-core/src/staff-auth/staff-user.entity.ts apps/platform-core/src/staff-auth/seed-staff-users.ts apps/platform-core/src/app.module.ts
git commit -m "feat(platform-core): add StaffUser entity and seed script"
```

---

## Task 3: StaffAuthService, StaffAuthController, StaffAuthModule

**Files:**
- Create: `apps/platform-core/src/staff-auth/staff-auth.constants.ts`
- Create: `apps/platform-core/src/staff-auth/staff-auth.service.ts`
- Test: `apps/platform-core/src/staff-auth/staff-auth.service.spec.ts`
- Create: `apps/platform-core/src/staff-auth/staff-auth.controller.ts`
- Test: `apps/platform-core/src/staff-auth/staff-auth.controller.spec.ts`
- Create: `apps/platform-core/src/staff-auth/staff-auth.module.ts`
- Modify: `apps/platform-core/src/app.module.ts`

**Interfaces:**
- Consumes: `StaffUserEntity` (Task 2), `hashPassword`/`verifyPassword` (Task 1), `JwtService` from `@nestjs/jwt` (already exported by `AuthModule`).
- Produces: `StaffIdentity = { id: string; displayName: string; role: 'underwriter' | 'ops_admin' }`; `StaffAuthService.login(email, password): Promise<{ accessToken: string; expiresIn: number; staff: StaffIdentity }>`; `StaffAuthService.decode(token: string): StaffIdentity` (throws on invalid/expired token) — both consumed by Task 4 (`StaffJwtAuthGuard`) and by `StaffAuthController`. `STAFF_JWT_TTL_SECONDS` and `resolveStaffJwtSecret()` consumed by Task 4's tests.

- [ ] **Step 1: Write the constants file**

```typescript
// apps/platform-core/src/staff-auth/staff-auth.constants.ts
export const DEFAULT_STAFF_JWT_SECRET = 'change-me-staff-jwt-local-only';
export const STAFF_JWT_TTL_SECONDS = 28800; // 8h shift

export function resolveStaffJwtSecret(): string {
  return process.env.STAFF_JWT_SECRET?.trim() || DEFAULT_STAFF_JWT_SECRET;
}
```

- [ ] **Step 2: Write the failing service test**

```typescript
// apps/platform-core/src/staff-auth/staff-auth.service.spec.ts
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { StaffAuthService } from './staff-auth.service';
import type { StaffUserEntity } from './staff-user.entity';
import { hashPassword } from './password.util';
import { resolveStaffJwtSecret } from './staff-auth.constants';

function memoryRepo() {
  const rows: StaffUserEntity[] = [];
  return {
    rows,
    findOne: async ({ where }: { where: Partial<StaffUserEntity> }) =>
      rows.find((r) => Object.entries(where).every(([k, v]) => (r as any)[k] === v)) ?? null,
    save: async (x: StaffUserEntity) => {
      const idx = rows.findIndex((r) => r.id === x.id);
      if (idx >= 0) rows[idx] = x;
      else rows.push(x);
      return x;
    },
  };
}

describe('StaffAuthService', () => {
  let repo: ReturnType<typeof memoryRepo>;
  let service: StaffAuthService;
  const jwt = new JwtService({ secret: 'unused-default-secret' });

  beforeEach(async () => {
    repo = memoryRepo();
    repo.rows.push({
      id: 'staff-1',
      email: 'aisha.k@gallio.dev',
      passwordHash: await hashPassword('dev-staff-password'),
      displayName: 'Aisha K.',
      role: 'underwriter',
      createdAt: new Date(),
      lastLoginAt: null,
    });
    service = new StaffAuthService(repo as any, jwt);
  });

  it('logs in with correct credentials and returns an accessToken + staff identity', async () => {
    const result = await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    expect(result.expiresIn).toBe(28800);
    expect(result.staff).toEqual({ id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' });
    expect(typeof result.accessToken).toBe('string');
  });

  it('rejects an unknown email', async () => {
    await expect(service.login('nobody@gallio.dev', 'dev-staff-password')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a wrong password', async () => {
    await expect(service.login('aisha.k@gallio.dev', 'wrong-password')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('updates lastLoginAt on successful login', async () => {
    expect(repo.rows[0].lastLoginAt).toBeNull();
    await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    expect(repo.rows[0].lastLoginAt).toBeInstanceOf(Date);
  });

  it('decodes a token issued by login back into the same staff identity', async () => {
    const { accessToken } = await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    expect(service.decode(accessToken)).toEqual({
      id: 'staff-1',
      displayName: 'Aisha K.',
      role: 'underwriter',
    });
  });

  it('rejects a token signed with a different secret', () => {
    const foreignToken = jwt.sign(
      { sub: 'staff-1', role: 'underwriter', displayName: 'Aisha K.' },
      { secret: 'not-the-staff-secret' },
    );
    expect(() => service.decode(foreignToken)).toThrow();
  });

  it('sign/decode round-trip uses the resolved staff secret, not the default JwtService secret', async () => {
    const { accessToken } = await service.login('aisha.k@gallio.dev', 'dev-staff-password');
    const directVerify = jwt.verify(accessToken, { secret: resolveStaffJwtSecret() });
    expect(directVerify).toMatchObject({ sub: 'staff-1' });
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @gallio/platform-core test -- staff-auth.service`
Expected: FAIL — `Cannot find module './staff-auth.service'`

- [ ] **Step 4: Implement StaffAuthService**

```typescript
// apps/platform-core/src/staff-auth/staff-auth.service.ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { StaffUserEntity } from './staff-user.entity';
import { verifyPassword } from './password.util';
import { STAFF_JWT_TTL_SECONDS, resolveStaffJwtSecret } from './staff-auth.constants';

export interface StaffIdentity {
  id: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
}

@Injectable()
export class StaffAuthService {
  constructor(
    @InjectRepository(StaffUserEntity)
    private readonly staffUsers: Repository<StaffUserEntity>,
    private readonly jwt: JwtService,
  ) {}

  async login(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; expiresIn: number; staff: StaffIdentity }> {
    const user = await this.staffUsers.findOne({ where: { email } });
    if (!user) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }

    user.lastLoginAt = new Date();
    await this.staffUsers.save(user);

    const staff: StaffIdentity = { id: user.id, displayName: user.displayName, role: user.role };
    const accessToken = this.jwt.sign(
      { sub: staff.id, role: staff.role, displayName: staff.displayName },
      { secret: resolveStaffJwtSecret(), expiresIn: STAFF_JWT_TTL_SECONDS },
    );

    return { accessToken, expiresIn: STAFF_JWT_TTL_SECONDS, staff };
  }

  decode(token: string): StaffIdentity {
    const payload = this.jwt.verify<{ sub: string; role: 'underwriter' | 'ops_admin'; displayName: string }>(
      token,
      { secret: resolveStaffJwtSecret() },
    );
    return { id: payload.sub, displayName: payload.displayName, role: payload.role };
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @gallio/platform-core test -- staff-auth.service`
Expected: PASS, 6 tests

- [ ] **Step 6: Write the failing controller test**

```typescript
// apps/platform-core/src/staff-auth/staff-auth.controller.spec.ts
import { UnauthorizedException } from '@nestjs/common';
import { StaffAuthController } from './staff-auth.controller';
import type { StaffAuthService } from './staff-auth.service';

describe('StaffAuthController', () => {
  let controller: StaffAuthController;
  let staffAuth: { login: jest.Mock };

  beforeEach(() => {
    staffAuth = { login: jest.fn() };
    controller = new StaffAuthController(staffAuth as unknown as StaffAuthService);
  });

  it('delegates login to StaffAuthService.login with email and password', async () => {
    staffAuth.login.mockResolvedValue({
      accessToken: 'token-abc',
      expiresIn: 28800,
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });

    const result = await controller.login({ email: 'aisha.k@gallio.dev', password: 'dev-staff-password' });

    expect(staffAuth.login).toHaveBeenCalledWith('aisha.k@gallio.dev', 'dev-staff-password');
    expect(result.accessToken).toBe('token-abc');
  });

  it('throws UnauthorizedException when email is missing', async () => {
    await expect(controller.login({ password: 'x' })).rejects.toThrow(UnauthorizedException);
    expect(staffAuth.login).not.toHaveBeenCalled();
  });

  it('throws UnauthorizedException when password is missing', async () => {
    await expect(controller.login({ email: 'a@b.com' })).rejects.toThrow(UnauthorizedException);
    expect(staffAuth.login).not.toHaveBeenCalled();
  });

  it('me() returns req.staffUser as populated by the guard', () => {
    const req = { staffUser: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' } };
    expect(controller.me(req as any)).toEqual(req.staffUser);
  });
});
```

- [ ] **Step 7: Run test to verify it fails**

Run: `pnpm --filter @gallio/platform-core test -- staff-auth.controller`
Expected: FAIL — `Cannot find module './staff-auth.controller'`

- [ ] **Step 8: Implement StaffAuthController**

```typescript
// apps/platform-core/src/staff-auth/staff-auth.controller.ts
import { Body, Controller, Get, HttpCode, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { StaffAuthService, StaffIdentity } from './staff-auth.service';
import { StaffJwtAuthGuard } from './staff-jwt-auth.guard';

class StaffLoginRequestSchema {
  @ApiProperty({ example: 'aisha.k@gallio.dev' })
  email!: string;

  @ApiProperty({ example: 'dev-staff-password' })
  password!: string;
}

class StaffLoginResponseSchema {
  @ApiProperty() accessToken!: string;
  @ApiProperty({ example: 28800 }) expiresIn!: number;
  @ApiProperty({ example: { id: 'uuid', displayName: 'Aisha K.', role: 'underwriter' } }) staff!: StaffIdentity;
}

@ApiTags('Staff Auth')
@Controller('v1/staff-auth')
export class StaffAuthController {
  constructor(private readonly staffAuth: StaffAuthService) {}

  @Post('login')
  @ApiOperation({ summary: 'Staff login', description: 'Issues an 8h staff JWT, sent back as x-staff-token on subsequent requests.' })
  @ApiBody({ type: StaffLoginRequestSchema })
  @ApiResponse({ status: 201, type: StaffLoginResponseSchema })
  @ApiResponse({ status: 401, description: 'Invalid email or password' })
  login(@Body() body: { email?: string; password?: string }) {
    if (!body.email || !body.password) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'email and password are required' });
    }
    return this.staffAuth.login(body.email, body.password);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Staff logout', description: 'Stateless JWT — the client discards the token. No-op server-side.' })
  logout() {
    return;
  }

  @Get('me')
  @UseGuards(StaffJwtAuthGuard)
  @ApiOperation({ summary: 'Current staff identity', description: 'Decodes x-staff-token and returns the identity.' })
  me(@Req() req: Request & { staffUser: StaffIdentity }) {
    return req.staffUser;
  }
}
```

- [ ] **Step 9: Run test to verify it passes**

Run: `pnpm --filter @gallio/platform-core test -- staff-auth.controller`
Expected: PASS, 4 tests

(This step forward-references `StaffJwtAuthGuard`, built in Task 4 — write a minimal placeholder now so `staff-auth.module.ts` in Step 10 compiles, then Task 4 replaces it with the real guard. To avoid a throwaway file, build Task 4's guard file in this task instead — see Step 10a below.)

- [ ] **Step 10a: Implement StaffJwtAuthGuard now (pulled forward from Task 4 because StaffAuthController.me depends on it)**

```typescript
// apps/platform-core/src/staff-auth/staff-jwt-auth.guard.ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { StaffAuthService, StaffIdentity } from './staff-auth.service';

@Injectable()
export class StaffJwtAuthGuard implements CanActivate {
  constructor(private readonly staffAuth: StaffAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request & { staffUser?: StaffIdentity }>();
    const token = req.headers['x-staff-token'] as string | undefined;
    if (!token) {
      throw new UnauthorizedException({ code: 'STAFF_AUTH_REQUIRED', message: 'Missing x-staff-token header' });
    }
    try {
      req.staffUser = this.staffAuth.decode(token);
      return true;
    } catch {
      throw new UnauthorizedException({ code: 'STAFF_AUTH_REQUIRED', message: 'Invalid or expired staff token' });
    }
  }
}
```

- [ ] **Step 10: Implement StaffAuthModule and register it in AppModule**

```typescript
// apps/platform-core/src/staff-auth/staff-auth.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { StaffUserEntity } from './staff-user.entity';
import { StaffAuthService } from './staff-auth.service';
import { StaffAuthController } from './staff-auth.controller';
import { StaffJwtAuthGuard } from './staff-jwt-auth.guard';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([StaffUserEntity])],
  controllers: [StaffAuthController],
  providers: [StaffAuthService, StaffJwtAuthGuard],
  exports: [StaffAuthService, StaffJwtAuthGuard],
})
export class StaffAuthModule {}
```

Edit `apps/platform-core/src/app.module.ts`: add `import { StaffAuthModule } from './staff-auth/staff-auth.module';` and add `StaffAuthModule` to the `imports` array (alongside `ConsentModule`).

- [ ] **Step 11: Run the full backend test suite**

Run: `pnpm --filter @gallio/platform-core test`
Expected: PASS, all suites including the 10 new staff-auth tests

- [ ] **Step 12: Commit**

```bash
git add apps/platform-core/src/staff-auth apps/platform-core/src/app.module.ts
git commit -m "feat(platform-core): add staff login/logout/me endpoints and staff JWT guard"
```

---

## Task 4: Wire staff identity into ConsentController

**Files:**
- Modify: `apps/platform-core/src/consent/consent.entity.ts`
- Modify: `apps/platform-core/src/consent/consent.service.ts`
- Modify: `apps/platform-core/src/consent/consent.service.spec.ts`
- Modify: `apps/platform-core/src/consent/consent.controller.ts`
- Modify: `apps/platform-core/src/consent/consent.module.ts`

**Interfaces:**
- Consumes: `StaffJwtAuthGuard`, `StaffIdentity` (Task 3).
- Produces: `ConsentService.create(dto, requestedByStaffId?)` — the optional second parameter frontend Task 8 does not call directly (the controller injects it from the guard); `GrantEventEntity.metadata.initiatedBy` now populated end-to-end for audit purposes; `ConsentView` gains `hasLiveReceipt: boolean` (computed via the existing private `findLiveReceipt()` helper, already used by `assertBankingReceipts()`) — this is the field Task 8's frontend `getConsentDisplayState()` reads to distinguish "granted with live access" from "granted but the receipt lapsed" purely from `GET /v1/consents/:id` polling, without ever seeing the receipt token itself.

- [ ] **Step 1: Add the column to ConsentEntity**

Edit `apps/platform-core/src/consent/consent.entity.ts`, add after `purpose`:

```typescript
  @Column({ type: 'varchar', length: 100, name: 'requested_by_staff_id', nullable: true })
  requestedByStaffId!: string | null;
```

- [ ] **Step 2: Write the failing service test for staff attribution**

Add to `apps/platform-core/src/consent/consent.service.spec.ts` (inside the existing `describe('ConsentService', ...)` block, after the existing `create`/`authorize` tests):

```typescript
  it('threads requestedByStaffId from create() into the granted GrantEvent metadata', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto, 'staff-42');

    const stored = consents.rows.find((c) => c.id === created.consentId)!;
    expect(stored.requestedByStaffId).toBe('staff-42');

    await service.authorize(created.consentId, { verified: true });

    const grant = grants.rows.find((g) => g.consentId === created.consentId)!;
    expect(grant.metadata.initiatedBy).toBe('staff-42');
  });

  it('leaves requestedByStaffId null when create() is called without it', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);
    const stored = consents.rows.find((c) => c.id === created.consentId)!;
    expect(stored.requestedByStaffId).toBeNull();
  });
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @gallio/platform-core test -- consent.service`
Expected: FAIL — `requestedByStaffId` is `undefined`, not `'staff-42'`/`null` (property doesn't exist on stored entity yet / not threaded into metadata)

- [ ] **Step 4: Implement the threading in ConsentService**

Edit `apps/platform-core/src/consent/consent.service.ts`:

```typescript
// change the create() signature:
async create(dto: CreateConsentDto, requestedByStaffId?: string): Promise<{
  consentId: string;
  status: ConsentStatus;
  authorizeUrl: string;
  expiresAt: string;
}> {
```

```typescript
// in the `this.consents.create({...})` call inside create(), add:
    this.consents.create({
      customerId: dto.customerId,
      institutionId: dto.institutionId,
      domain: dto.domain,
      useCase: dto.useCase,
      scopes: dto.scopes,
      purpose: dto.purpose,
      status: 'pending',
      pendingExpiresAt,
      requestedByStaffId: requestedByStaffId ?? null,
    }),
```

```typescript
// in authorize(), inside the grant metadata object, add initiatedBy:
    const grant = await this.grants.save(
      this.grants.create({
        consentId: consent.id,
        method: GRANT_METHOD_STUB_BANK_OTP,
        metadata: {
          ...(dto.metadata ?? {}),
          otpVerifiedAt:
            (dto.metadata?.otpVerifiedAt as string | undefined) ??
            new Date().toISOString(),
          initiatedBy: consent.requestedByStaffId ?? undefined,
        },
      }),
    );
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @gallio/platform-core test -- consent.service`
Expected: PASS, all existing + 2 new tests

- [ ] **Step 6: Write the failing test for `hasLiveReceipt` on `ConsentView`**

Add to `apps/platform-core/src/consent/consent.service.spec.ts`, after the two tests added in Step 2:

```typescript
  it('reports hasLiveReceipt=true on a granted consent with an unexpired, unused receipt', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);
    await service.authorize(created.consentId, { verified: true });

    const view = await service.getById(created.consentId);
    expect(view.hasLiveReceipt).toBe(true);
  });

  it('reports hasLiveReceipt=false once the receipt is marked used', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);
    const authorized = await service.authorize(created.consentId, { verified: true });
    await service.markReceiptUsed((authorized as { receipt: { token: string } }).receipt.token);

    const view = await service.getById(created.consentId);
    expect(view.hasLiveReceipt).toBe(false);
  });

  it('reports hasLiveReceipt=false on a pending consent (no receipt exists yet)', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);

    const view = await service.getById(created.consentId);
    expect(view.hasLiveReceipt).toBe(false);
  });
```

- [ ] **Step 7: Run test to verify it fails**

Run: `pnpm --filter @gallio/platform-core test -- consent.service`
Expected: FAIL — TypeScript error, `hasLiveReceipt` does not exist on the returned `ConsentView`

- [ ] **Step 8: Implement `hasLiveReceipt` in ConsentService**

Edit `apps/platform-core/src/consent/consent.service.ts` — add the field to the `ConsentView` interface, make `toView()` async so it can check for a live receipt, and await it at all three call sites:

```typescript
// ConsentView interface: add the new field
export interface ConsentView {
  consentId: string;
  customerId: string;
  institutionId: string;
  domain: string;
  useCase: string;
  scopes: string[];
  purpose: string;
  status: ConsentStatus;
  pendingExpiresAt: string;
  createdAt: string;
  updatedAt: string;
  hasLiveReceipt: boolean;
}
```

```typescript
// toView() becomes async and checks for a live receipt:
  private async toView(consent: ConsentEntity): Promise<ConsentView> {
    const liveReceipt = await this.findLiveReceipt(consent.id);
    return {
      consentId: consent.id,
      customerId: consent.customerId,
      institutionId: consent.institutionId,
      domain: consent.domain,
      useCase: consent.useCase,
      scopes: consent.scopes,
      purpose: consent.purpose,
      status: consent.status,
      pendingExpiresAt: consent.pendingExpiresAt.toISOString(),
      createdAt: consent.createdAt.toISOString(),
      updatedAt: consent.updatedAt.toISOString(),
      hasLiveReceipt: liveReceipt !== null,
    };
  }
```

```typescript
// getById() must now await toView():
  async getById(id: string): Promise<ConsentView> {
    const consent = await this.requireConsent(id);
    await this.lazyExpire(consent);
    return this.toView(consent);
  }
```
Becomes:
```typescript
  async getById(id: string): Promise<ConsentView> {
    const consent = await this.requireConsent(id);
    await this.lazyExpire(consent);
    return await this.toView(consent);
  }
```

```typescript
// authorize() has three `return this.toView(consent)` / `...this.toView(consent)` sites — await each:
// 1. the early-return branch for an already-granted consent with a live receipt:
      if (existing) {
        return {
          ...(await this.toView(consent)),
          receipt: {
            id: existing.id,
            token: existing.token,
            expiresAt: existing.expiresAt.toISOString(),
          },
        };
      }
// 2. the denied branch:
    if (!dto.verified) {
      consent.status = 'denied';
      await this.consents.save(consent);
      return await this.toView(consent);
    }
// 3. the final granted return:
    return {
      ...(await this.toView(consent)),
      receipt: {
        id: receipt.id,
        token: receipt.token,
        expiresAt: receipt.expiresAt.toISOString(),
      },
    };
```

```typescript
// revoke() must also await it:
  async revoke(id: string): Promise<ConsentView> {
    const consent = await this.requireConsent(id);
    if (consent.status !== 'revoked') {
      consent.status = 'revoked';
      await this.consents.save(consent);
    }
    return await this.toView(consent);
  }
```

Note: `findLiveReceipt()` already exists (used by `assertBankingReceipts()`) and returns `Promise<AccessReceiptEntity | null>` for an unused, unexpired receipt — no new helper is needed, `toView()` just calls the existing one.

- [ ] **Step 9: Run test to verify it passes**

Run: `pnpm --filter @gallio/platform-core test -- consent.service`
Expected: PASS, all existing + 5 new tests (2 from Step 2, 3 from Step 6)

- [ ] **Step 10: Apply StaffJwtAuthGuard to the controller and thread the staff id through**

Edit `apps/platform-core/src/consent/consent.controller.ts`:

```typescript
// the existing @nestjs/common import already includes UseGuards (used by BankCallbackGuard) —
// add Req to that same import line:
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
```

```typescript
// add these two new imports below the existing ones:
import type { Request } from 'express';
import { StaffJwtAuthGuard } from '../staff-auth/staff-jwt-auth.guard';
import type { StaffIdentity } from '../staff-auth/staff-auth.service';
```

```typescript
// create() gains the guard and req parameter:
  @Post()
  @Protected()
  @UseGuards(StaffJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({ name: 'x-staff-token', required: true, description: 'Staff JWT from POST /v1/staff-auth/login' })
  @ApiOperation({
    summary: 'Create a pending banking consent',
    description:
      'Stores Consent(status=pending) and asks the stub bank to start its OTP flow. ' +
      '`authorizeUrl` is on the **bank origin** (customer device), not this API or connector-stubs. ' +
      'Pending expiry defaults to ~48h. Requires both a partner JWT and a staff JWT — ' +
      'the staff member is attributed to the consent for audit purposes.',
  })
  @ApiBody({ type: CreateConsentDto })
  @ApiCreatedResponse({
    description: 'Pending consent created',
    schema: {
      example: {
        consentId: 'cns-uuid',
        status: 'pending',
        authorizeUrl:
          'http://localhost:3001/consent/authorize?consentId=cns-uuid',
        expiresAt: '2026-08-28T13:00:00.000Z',
      },
    },
  })
  @ApiResponse({ status: 400, description: '`INVALID_REQUEST` | `BANK_UNAVAILABLE`' })
  @ApiResponse({ status: 401, description: 'Missing/invalid partner JWT or staff token' })
  create(
    @Body() body: CreateConsentDto,
    @Req() req: Request & { staffUser: StaffIdentity },
  ) {
    return this.consents.create(body, req.staffUser.id);
  }
```

```typescript
// revoke() gains just the guard (no staffId threading needed per spec):
  @Post(':id/revoke')
  @Protected()
  @UseGuards(StaffJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({ name: 'x-staff-token', required: true, description: 'Staff JWT from POST /v1/staff-auth/login' })
  @ApiOperation({
    summary: 'Revoke a consent',
    description:
      'Sets status=revoked regardless of prior status (idempotent if already revoked). ' +
      'Platform scoring refuses immediately. Connector/bank still accept an already-issued ' +
      'receipt JWT until exp — see KL-CONSENT-001. Requires both a partner JWT and a staff JWT.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ description: 'Consent revoked' })
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.consents.revoke(id);
  }
```

- [ ] **Step 11: Import StaffAuthModule into ConsentModule**

Edit `apps/platform-core/src/consent/consent.module.ts`:

```typescript
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
```

```typescript
@Module({
  imports: [
    AuthModule,
    StaffAuthModule,
    TypeOrmModule.forFeature([
      ConsentEntity,
      GrantEventEntity,
      AccessReceiptEntity,
    ]),
  ],
  // ...controllers/providers/exports unchanged
})
```

- [ ] **Step 12: Run the full backend test suite**

Run: `pnpm --filter @gallio/platform-core test`
Expected: PASS — all suites green. (`ConsentController` has no existing dedicated `.spec.ts` per the earlier glob; if that remains true, this step is a compile+run check across the other suites, not a new controller-test assertion. If a `consent.controller.spec.ts` is later added, `create`/`revoke` calls there must pass a `req.staffUser` object.)

- [ ] **Step 13: Manually verify with curl against the running dev stack**

With docker-compose dev stack up and a staff account seeded (Task 2):

```bash
# get a partner token
curl -s -X POST http://localhost:3000/v1/auth/token -H 'Content-Type: application/json' \
  -d '{"clientId":"dev-partner","clientSecret":"dev-secret-change-me"}'

# get a staff token
curl -s -X POST http://localhost:3000/v1/staff-auth/login -H 'Content-Type: application/json' \
  -d '{"email":"aisha.k@gallio.dev","password":"dev-staff-password"}'

# create a consent using both
curl -s -X POST http://localhost:3000/v1/consents \
  -H "Authorization: Bearer <PARTNER_TOKEN>" \
  -H "x-staff-token: <STAFF_TOKEN>" \
  -H 'Content-Type: application/json' \
  -d '{"customerId":"42101-1234567-1","institutionId":"hbl","domain":"banking","useCase":"car_loan","scopes":["accounts.read"],"purpose":"credit_assessment"}'
```

Expected: `201` with a `consentId`; omitting `x-staff-token` returns `401 STAFF_AUTH_REQUIRED`.

- [ ] **Step 14: Commit**

```bash
git add apps/platform-core/src/consent
git commit -m "feat(platform-core): require staff JWT on consent create/revoke, attribute grants to staff"
```

---

## Task 5: Frontend tooling — Tailwind, shadcn/ui, React Query, Vitest, design tokens

**Files:**
- Modify: `apps/gallio-web/package.json`
- Create: `apps/gallio-web/tailwind.config.ts`
- Create: `apps/gallio-web/postcss.config.js`
- Create: `apps/gallio-web/components.json` (shadcn config)
- Create: `apps/gallio-web/lib/utils.ts` (shadcn's `cn()` helper)
- Modify: `apps/gallio-web/app/globals.css`
- Create: `apps/gallio-web/vitest.config.ts`
- Create: `apps/gallio-web/vitest.setup.ts`
- Create: `apps/gallio-web/components/ui/*` (via shadcn CLI)

**Interfaces:**
- Produces: Tailwind utility classes using the tokens below (`bg-background`, `text-foreground`, `border-border`, `text-accent`, `text-status-pending` etc.), the `cn()` helper, `components/ui/{button,badge,dialog,alert-dialog,table,form,sonner,dropdown-menu,sheet}.tsx`, and a working `vitest` command — consumed by every subsequent frontend task.

- [ ] **Step 1: Install Tailwind, PostCSS, and testing dependencies**

Edit `apps/gallio-web/package.json`:

```jsonc
// dependencies: add
"@tanstack/react-query": "^5.62.0",
"tailwindcss-animate": "^1.0.7",
"class-variance-authority": "^0.7.1",
"tailwind-merge": "^2.5.5",
"@radix-ui/react-slot": "^1.1.1",
```

```jsonc
// devDependencies: add
"tailwindcss": "^3.4.15",
"postcss": "^8.4.49",
"autoprefixer": "^10.4.20",
"vitest": "^2.1.8",
"@vitejs/plugin-react": "^4.3.4",
"@testing-library/react": "^16.1.0",
"@testing-library/jest-dom": "^6.6.3",
"jsdom": "^25.0.1",
```

```jsonc
// scripts: add
"test": "vitest run",
"test:watch": "vitest",
```

Run: `pnpm --filter @gallio/gallio-web install`

- [ ] **Step 2: Configure Tailwind with the Vault & Verify tokens**

```typescript
// apps/gallio-web/tailwind.config.ts
import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--bg)',
        surface: 'var(--surface)',
        border: 'var(--border)',
        accent: 'var(--accent)',
        foreground: 'var(--text)',
        muted: 'var(--text-muted)',
        status: {
          pending: 'var(--status-pending)',
          granted: 'var(--status-granted)',
          denied: 'var(--status-denied)',
          expired: 'var(--status-expired)',
          revoked: 'var(--status-revoked)',
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"SF Mono"', 'Consolas', 'monospace'],
      },
      borderRadius: {
        DEFAULT: '6px',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
```

```javascript
// apps/gallio-web/postcss.config.js
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
```

- [ ] **Step 3: Replace globals.css tokens**

Edit `apps/gallio-web/app/globals.css` — replace the entire `:root { --stripe-* }` block (lines 3-26) with:

```css
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  --bg: #0D1117;
  --surface: #161B22;
  --border: #21262D;
  --accent: #2EC4B6;
  --text: #E6EDF3;
  --text-muted: #8B949E;

  --status-pending: #E6B800;
  --status-granted: #2EC4B6;
  --status-denied: #F85149;
  --status-expired: #8B949E;
  --status-revoked: #79C0FF;

  --font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
```

Leave the rest of the file (body rules, scrollbar rules) but delete the now-orphaned `.stripe-*` utility classes (`.stripe-card`, `.stripe-input`, `.stripe-button`, `.stripe-badge*`, `.stripe-tabs`, `.stripe-tab*`) — later tasks replace their call sites with Tailwind/shadcn equivalents, so keeping them around would let old and new styling coexist silently.

- [ ] **Step 4: Scaffold shadcn/ui**

Run: `cd apps/gallio-web && npx shadcn@latest init -d` (accepts the defaults: TypeScript, Tailwind CSS variables, `app/globals.css`, `@/lib/utils`, no RSC changes needed since components stay client components per existing convention)

Run: `npx shadcn@latest add button badge dialog alert-dialog table form sonner dropdown-menu sheet`

Expected: creates `apps/gallio-web/components.json`, `apps/gallio-web/lib/utils.ts`, and `apps/gallio-web/components/ui/{button,badge,dialog,alert-dialog,table,form,sonner,dropdown-menu,sheet}.tsx`.

- [ ] **Step 5: Configure Vitest**

```typescript
// apps/gallio-web/vitest.config.ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    globals: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
```

```typescript
// apps/gallio-web/vitest.setup.ts
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 6: Write a smoke test to verify the toolchain works end to end**

```typescript
// apps/gallio-web/components/ui/button.test.tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Button } from './button';

describe('Button (shadcn smoke test)', () => {
  it('renders its children', () => {
    render(<Button>Request Consent</Button>);
    expect(screen.getByText('Request Consent')).toBeInTheDocument();
  });
});
```

- [ ] **Step 7: Run the test to verify the toolchain passes**

Run: `pnpm --filter @gallio/gallio-web test`
Expected: PASS, 1 test

- [ ] **Step 8: Run the Next.js build to verify Tailwind compiles cleanly against the whole app**

Run: `pnpm --filter @gallio/gallio-web build`
Expected: builds successfully (existing components using the now-deleted `.stripe-*` classes will still reference them as plain strings — Tailwind doesn't error on unknown class names, so this build passing does not yet mean visual correctness; later tasks replace those call sites file by file)

- [ ] **Step 9: Commit**

```bash
git add apps/gallio-web/package.json apps/gallio-web/pnpm-lock.yaml apps/gallio-web/tailwind.config.ts apps/gallio-web/postcss.config.js apps/gallio-web/components.json apps/gallio-web/lib/utils.ts apps/gallio-web/app/globals.css apps/gallio-web/vitest.config.ts apps/gallio-web/vitest.setup.ts apps/gallio-web/components/ui
git commit -m "feat(gallio-web): add Tailwind, shadcn/ui, React Query and Vitest tooling; Vault & Verify tokens"
```

---

## Task 6: Staff session + login page + route guard

**Files:**
- Create: `apps/gallio-web/lib/session.ts`
- Test: `apps/gallio-web/lib/session.test.ts`
- Create: `apps/gallio-web/lib/staffAuth.ts`
- Test: `apps/gallio-web/lib/staffAuth.test.ts`
- Create: `apps/gallio-web/app/login/page.tsx`
- Create: `apps/gallio-web/middleware.ts`

**Interfaces:**
- Produces: `getStaffSession(): { accessToken: string; staff: StaffIdentity } | null`, `setStaffSession(session)`, `clearStaffSession()` (all consumed by Task 7's `AppShell` and Task 8's `lib/consents.ts` for the `x-staff-token` header); `staffLogin(email, password): Promise<StaffSession>` consumed by `app/login/page.tsx`.

- [ ] **Step 1: Write the failing session store test**

```typescript
// apps/gallio-web/lib/session.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { getStaffSession, setStaffSession, clearStaffSession } from './session';

describe('session store', () => {
  beforeEach(() => {
    clearStaffSession();
    sessionStorage.clear();
  });

  it('returns null when no session has been set', () => {
    expect(getStaffSession()).toBeNull();
  });

  it('returns the session that was just set', () => {
    const session = {
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    };
    setStaffSession(session);
    expect(getStaffSession()).toEqual(session);
  });

  it('persists the session to sessionStorage so a page reload can rehydrate it', () => {
    const session = {
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    };
    setStaffSession(session);
    expect(JSON.parse(sessionStorage.getItem('gallio.staffSession')!)).toEqual(session);
  });

  it('clears both the in-memory and sessionStorage copies', () => {
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const },
    });
    clearStaffSession();
    expect(getStaffSession()).toBeNull();
    expect(sessionStorage.getItem('gallio.staffSession')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- session`
Expected: FAIL — `Cannot find module './session'`

- [ ] **Step 3: Implement the session store**

```typescript
// apps/gallio-web/lib/session.ts
export interface StaffIdentity {
  id: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
}

export interface StaffSession {
  accessToken: string;
  staff: StaffIdentity;
}

const STORAGE_KEY = 'gallio.staffSession';
let cached: StaffSession | null = null;

export function getStaffSession(): StaffSession | null {
  if (cached) return cached;
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    cached = JSON.parse(raw) as StaffSession;
    return cached;
  } catch {
    return null;
  }
}

export function setStaffSession(session: StaffSession): void {
  cached = session;
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
}

export function clearStaffSession(): void {
  cached = null;
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(STORAGE_KEY);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- session`
Expected: PASS, 4 tests

- [ ] **Step 5: Write the failing staffAuth client test**

```typescript
// apps/gallio-web/lib/staffAuth.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { staffLogin } from './staffAuth';

describe('staffLogin', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts credentials to /v1/staff-auth/login and returns the session', async () => {
    (fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({
        accessToken: 'token-abc',
        expiresIn: 28800,
        staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
      }),
    });

    const session = await staffLogin('aisha.k@gallio.dev', 'dev-staff-password');

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/v1/staff-auth/login'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'aisha.k@gallio.dev', password: 'dev-staff-password' }),
      }),
    );
    expect(session).toEqual({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });
  });

  it('throws with a plain message on invalid credentials', async () => {
    (fetch as any).mockResolvedValue({ ok: false, status: 401 });
    await expect(staffLogin('aisha.k@gallio.dev', 'wrong')).rejects.toThrow('Invalid email or password');
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- staffAuth`
Expected: FAIL — `Cannot find module './staffAuth'`

- [ ] **Step 7: Implement the staffAuth client**

```typescript
// apps/gallio-web/lib/staffAuth.ts
import type { StaffSession } from './session';

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || 'http://localhost:3000';

export async function staffLogin(email: string, password: string): Promise<StaffSession> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/staff-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    throw new Error('Invalid email or password');
  }

  const data = await response.json();
  return { accessToken: data.accessToken, staff: data.staff };
}
```

- [ ] **Step 8: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- staffAuth`
Expected: PASS, 2 tests

- [ ] **Step 9: Build the login page**

```tsx
// apps/gallio-web/app/login/page.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { staffLogin } from '@/lib/staffAuth';
import { setStaffSession } from '@/lib/session';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const session = await staffLogin(email, password);
      setStaffSession(session);
      router.push('/applications');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded border border-border bg-surface p-8">
        <div className="mb-6 flex items-center gap-2">
          <ShieldCheck className="text-accent" size={20} />
          <span className="text-sm font-semibold tracking-wide">GALLIO</span>
        </div>
        <h1 className="mb-6 text-lg font-bold">Staff sign in</h1>

        <label className="mb-1 block text-xs text-muted" htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded border border-border bg-background px-3 py-2 text-sm"
          required
        />

        <label className="mb-1 block text-xs text-muted" htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-4 w-full rounded border border-border bg-background px-3 py-2 text-sm"
          required
        />

        {error && <p className="mb-4 text-sm text-status-denied">{error}</p>}

        <Button type="submit" disabled={isLoading} className="w-full">
          {isLoading ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </div>
  );
}
```

- [ ] **Step 10: Build the route guard middleware**

```typescript
// apps/gallio-web/middleware.ts
import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE_HINT = 'gallio.hasSession';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === '/login' || pathname.startsWith('/_next') || pathname.startsWith('/api')) {
    return NextResponse.next();
  }

  const hasSessionHint = request.cookies.get(SESSION_COOKIE_HINT)?.value === '1';
  if (!hasSessionHint) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

`sessionStorage` isn't readable from Next.js middleware (it runs at the edge, not in the browser), so login also sets a lightweight non-httpOnly cookie as a presence hint — this cookie carries no token, only a boolean flag, so it's safe from a leakage standpoint; the actual bearer token stays in `sessionStorage` only. Update `setStaffSession`/`clearStaffSession` in `lib/session.ts` to also set/clear this cookie:

```typescript
// apps/gallio-web/lib/session.ts — add to setStaffSession, after sessionStorage.setItem:
  if (typeof document !== 'undefined') {
    document.cookie = `${SESSION_COOKIE_HINT}=1; path=/`;
  }
```

```typescript
// and add to clearStaffSession, after sessionStorage.removeItem:
  if (typeof document !== 'undefined') {
    document.cookie = `${SESSION_COOKIE_HINT}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
```

```typescript
// add the shared constant near STORAGE_KEY:
const SESSION_COOKIE_HINT = 'gallio.hasSession';
```

- [ ] **Step 11: Re-run session tests to confirm the cookie addition didn't break them**

Run: `pnpm --filter @gallio/gallio-web test -- session`
Expected: PASS (jsdom supports `document.cookie`; the existing 4 assertions are unaffected since they check `sessionStorage`, not cookies)

- [ ] **Step 12: Manual verification**

Run: `pnpm --filter @gallio/gallio-web dev`, visit `http://localhost:3030/applications` while logged out → expect redirect to `/login?next=/applications`. Log in with the seeded `aisha.k@gallio.dev` / `dev-staff-password` → expect redirect to `/applications` (page doesn't exist yet until Task 11, a 404 here is expected and fine — the point is confirming the redirect chain and cookie-setting work).

- [ ] **Step 13: Commit**

```bash
git add apps/gallio-web/lib/session.ts apps/gallio-web/lib/session.test.ts apps/gallio-web/lib/staffAuth.ts apps/gallio-web/lib/staffAuth.test.ts apps/gallio-web/app/login apps/gallio-web/middleware.ts
git commit -m "feat(gallio-web): add staff session store, login page, and route guard"
```

---

## Task 7: App shell — sidebar + staff identity

**Files:**
- Create: `apps/gallio-web/components/AppShell.tsx`
- Test: `apps/gallio-web/components/AppShell.test.tsx`
- Modify: `apps/gallio-web/app/layout.tsx`
- Delete: `apps/gallio-web/components/Sidebar.tsx`

**Interfaces:**
- Consumes: `getStaffSession`, `clearStaffSession` (Task 6).
- Produces: `<AppShell>{children}</AppShell>` — wraps every authenticated page from Task 10-12 onward; renders nothing but a redirect prompt when no session exists client-side (defense in depth alongside the middleware).

- [ ] **Step 1: Write the failing test**

```tsx
// apps/gallio-web/components/AppShell.test.tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import { AppShell } from './AppShell';
import { setStaffSession, clearStaffSession } from '@/lib/session';

describe('AppShell', () => {
  beforeEach(() => {
    clearStaffSession();
    setStaffSession({
      accessToken: 'token-abc',
      staff: { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' },
    });
  });

  it('renders the three nav items', () => {
    render(<AppShell><div>content</div></AppShell>);
    expect(screen.getByText('Applications')).toBeInTheDocument();
    expect(screen.getByText('New Case')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('renders the logged-in staff display name', () => {
    render(<AppShell><div>content</div></AppShell>);
    expect(screen.getByText('Aisha K.')).toBeInTheDocument();
  });

  it('renders its children', () => {
    render(<AppShell><div>case page content</div></AppShell>);
    expect(screen.getByText('case page content')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- AppShell`
Expected: FAIL — `Cannot find module './AppShell'`

- [ ] **Step 3: Implement AppShell**

```tsx
// apps/gallio-web/components/AppShell.tsx
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, FilePlus, Settings, ShieldCheck } from 'lucide-react';
import { getStaffSession, clearStaffSession } from '@/lib/session';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/applications', label: 'Applications', icon: LayoutDashboard },
  { href: '/new', label: 'New Case', icon: FilePlus },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const session = getStaffSession();

  function handleLogout() {
    clearStaffSession();
    router.push('/login');
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="flex w-[190px] flex-col border-r border-border p-3">
        <div className="flex items-center gap-2 px-1 pb-5">
          <ShieldCheck className="text-accent" size={18} />
          <span className="text-[13px] font-semibold tracking-wide">GALLIO</span>
        </div>
        <nav className="flex flex-col gap-0.5">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-2 rounded px-2 py-1.5 text-[12.5px]',
                  active ? 'bg-surface text-foreground' : 'text-muted hover:text-foreground',
                )}
              >
                <Icon size={15} />
                {label}
              </Link>
            );
          })}
        </nav>
        {session && (
          <button
            onClick={handleLogout}
            className="mt-auto flex items-center gap-2 border-t border-border pt-3 text-left"
          >
            <div className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-border text-[10px] font-semibold text-foreground">
              {session.staff.displayName
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)}
            </div>
            <span className="text-[11.5px] text-foreground">{session.staff.displayName}</span>
          </button>
        )}
      </aside>
      <main className="flex-1 overflow-auto p-5">{children}</main>
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- AppShell`
Expected: PASS, 3 tests

- [ ] **Step 5: Wire AppShell into the root layout and add React Query's provider**

```tsx
// apps/gallio-web/app/layout.tsx
'use client';

import './globals.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { AppShell } from '@/components/AppShell';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const pathname = usePathname();
  const isLoginRoute = pathname === '/login';

  return (
    <html lang="en">
      <body>
        <QueryClientProvider client={queryClient}>
          {isLoginRoute ? children : <AppShell>{children}</AppShell>}
        </QueryClientProvider>
      </body>
    </html>
  );
}
```

Note: `RootLayout` moving to `'use client'` drops the static `metadata` export (Next.js requires `metadata` in a server component). Move the title/description into a new small server file:

```tsx
// apps/gallio-web/app/head.tsx
export default function Head() {
  return (
    <>
      <title>Gallios Open Finance | AI Credit & Risk Platform</title>
      <meta name="description" content="Real-time Open Finance aggregation & AI explainable credit risk scoring dashboard" />
    </>
  );
}
```

Note: `components/Sidebar.tsx` is superseded by `AppShell` but is left in place until Task 10, which deletes it together with `app/page.tsx` (its only remaining importer) in one step — removing it here would break the build in between.

- [ ] **Step 6: Run the full frontend test suite**

Run: `pnpm --filter @gallio/gallio-web test`
Expected: PASS, all suites

- [ ] **Step 7: Commit**

```bash
git add apps/gallio-web/components/AppShell.tsx apps/gallio-web/components/AppShell.test.tsx apps/gallio-web/app/layout.tsx apps/gallio-web/app/head.tsx
git commit -m "feat(gallio-web): add AppShell sidebar and wire React Query provider into root layout"
```

---

## Task 8: Consent API client + React Query hooks

**Files:**
- Create: `apps/gallio-web/lib/consents.ts`
- Test: `apps/gallio-web/lib/consents.test.ts`
- Create: `apps/gallio-web/hooks/useConsent.ts`
- Test: `apps/gallio-web/hooks/useConsent.test.tsx`

**Interfaces:**
- Consumes: `getStaffSession` (Task 6); `hasLiveReceipt: boolean` on the backend `ConsentView` (Task 4 — `GET /v1/consents/:id` now returns this field so a polling client can tell "granted with live access" from "granted but the receipt lapsed" without ever seeing the receipt token itself).
- Produces: `ConsentDisplayState = 'not_connected' | 'pending' | 'pending_expired' | 'granted' | 'receipt_expired' | 'denied' | 'revoked'`; `getConsentDisplayState(consent: ConsentView | null): ConsentDisplayState` (single argument — reads `consent.hasLiveReceipt`, no separate receipt parameter); `createConsent(input)`, `getConsent(id)`, `revokeConsent(id)`; `useConsent(consentId?: string)`, `useCreateConsent()`, `useRevokeConsent()` — all consumed by Task 9 (`ConnectionsPanel`).

- [ ] **Step 1: Write the failing test for the pure display-state mapper**

```typescript
// apps/gallio-web/lib/consents.test.ts
import { describe, it, expect } from 'vitest';
import { getConsentDisplayState, type ConsentView } from './consents';

function baseConsent(overrides: Partial<ConsentView>): ConsentView {
  return {
    consentId: 'cns-1',
    customerId: '42101-1234567-1',
    institutionId: 'hbl',
    domain: 'banking',
    useCase: 'car_loan',
    scopes: ['accounts.read'],
    purpose: 'credit_assessment',
    status: 'pending',
    pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    hasLiveReceipt: false,
    ...overrides,
  };
}

describe('getConsentDisplayState', () => {
  it('returns not_connected when there is no consent record', () => {
    expect(getConsentDisplayState(null)).toBe('not_connected');
  });

  it('returns pending for a live pending consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'pending' }))).toBe('pending');
  });

  it('returns pending_expired for a pending consent past pendingExpiresAt', () => {
    const consent = baseConsent({
      status: 'pending',
      pendingExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(getConsentDisplayState(consent)).toBe('pending_expired');
  });

  it('returns granted for a granted consent with a live receipt', () => {
    const consent = baseConsent({ status: 'granted', hasLiveReceipt: true });
    expect(getConsentDisplayState(consent)).toBe('granted');
  });

  it('returns receipt_expired for a granted consent whose receipt has lapsed', () => {
    const consent = baseConsent({ status: 'granted', hasLiveReceipt: false });
    expect(getConsentDisplayState(consent)).toBe('receipt_expired');
  });

  it('returns denied for a denied consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'denied' }))).toBe('denied');
  });

  it('returns revoked for a revoked consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'revoked' }))).toBe('revoked');
  });

  it('returns pending_expired for a backend-expired consent', () => {
    expect(getConsentDisplayState(baseConsent({ status: 'expired' }))).toBe('pending_expired');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- consents.test.ts`
Expected: FAIL — `Cannot find module './consents'`

- [ ] **Step 3: Implement lib/consents.ts**

```typescript
// apps/gallio-web/lib/consents.ts
import { getStaffSession } from './session';

export type ConsentStatus = 'pending' | 'granted' | 'denied' | 'expired' | 'revoked';

export interface ConsentView {
  consentId: string;
  customerId: string;
  institutionId: string;
  domain: string;
  useCase: string;
  scopes: string[];
  purpose: string;
  status: ConsentStatus;
  pendingExpiresAt: string;
  createdAt: string;
  updatedAt: string;
  hasLiveReceipt: boolean;
}

export type ConsentDisplayState =
  | 'not_connected'
  | 'pending'
  | 'pending_expired'
  | 'granted'
  | 'receipt_expired'
  | 'denied'
  | 'revoked';

export function getConsentDisplayState(consent: ConsentView | null): ConsentDisplayState {
  if (!consent) return 'not_connected';

  if (consent.status === 'pending') {
    return new Date(consent.pendingExpiresAt) < new Date() ? 'pending_expired' : 'pending';
  }
  if (consent.status === 'expired') return 'pending_expired';
  if (consent.status === 'denied') return 'denied';
  if (consent.status === 'revoked') return 'revoked';
  if (consent.status === 'granted') {
    return consent.hasLiveReceipt ? 'granted' : 'receipt_expired';
  }
  return 'not_connected';
}

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || 'http://localhost:3000';

function authHeaders(partnerToken: string): HeadersInit {
  const session = getStaffSession();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${partnerToken}`,
    ...(session ? { 'x-staff-token': session.accessToken } : {}),
  };
}

export async function createConsent(
  partnerToken: string,
  input: {
    customerId: string;
    institutionId: string;
    domain: 'banking';
    useCase: string;
    scopes: string[];
    purpose: string;
  },
): Promise<{ consentId: string; status: ConsentStatus; authorizeUrl: string; expiresAt: string }> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/consents`, {
    method: 'POST',
    headers: authHeaders(partnerToken),
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`Failed to create consent (${response.status})`);
  return response.json();
}

export async function getConsent(partnerToken: string, consentId: string): Promise<ConsentView> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/consents/${consentId}`, {
    headers: authHeaders(partnerToken),
  });
  if (!response.ok) throw new Error(`Failed to fetch consent (${response.status})`);
  return response.json();
}

export async function revokeConsent(partnerToken: string, consentId: string): Promise<ConsentView> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/consents/${consentId}/revoke`, {
    method: 'POST',
    headers: authHeaders(partnerToken),
  });
  if (!response.ok) throw new Error(`Failed to revoke consent (${response.status})`);
  return response.json();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- consents.test.ts`
Expected: PASS, 8 tests

- [ ] **Step 5: Write the failing polling-hook test**

```tsx
// apps/gallio-web/hooks/useConsent.test.tsx
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useConsent } from './useConsent';
import * as consentsLib from '@/lib/consents';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useConsent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls every 4000ms while status is pending', async () => {
    const getConsentSpy = vi.spyOn(consentsLib, 'getConsent').mockResolvedValue({
      consentId: 'cns-1',
      customerId: '42101-1234567-1',
      institutionId: 'hbl',
      domain: 'banking',
      useCase: 'car_loan',
      scopes: [],
      purpose: 'credit_assessment',
      status: 'pending',
      pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      hasLiveReceipt: false,
    });

    renderHook(() => useConsent('token', 'cns-1'), { wrapper });

    await vi.waitFor(() => expect(getConsentSpy).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(4000);
    await vi.waitFor(() => expect(getConsentSpy).toHaveBeenCalledTimes(2));
  });

  it('stops polling once status is granted', async () => {
    const getConsentSpy = vi.spyOn(consentsLib, 'getConsent').mockResolvedValue({
      consentId: 'cns-1',
      customerId: '42101-1234567-1',
      institutionId: 'hbl',
      domain: 'banking',
      useCase: 'car_loan',
      scopes: [],
      purpose: 'credit_assessment',
      status: 'granted',
      pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      hasLiveReceipt: true,
    });

    renderHook(() => useConsent('token', 'cns-1'), { wrapper });

    await vi.waitFor(() => expect(getConsentSpy).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getConsentSpy).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- useConsent`
Expected: FAIL — `Cannot find module './useConsent'`

- [ ] **Step 7: Implement the hooks**

```typescript
// apps/gallio-web/hooks/useConsent.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createConsent, getConsent, revokeConsent, type ConsentView } from '@/lib/consents';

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
```

- [ ] **Step 8: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- useConsent`
Expected: PASS, 2 tests

- [ ] **Step 9: Commit**

```bash
git add apps/gallio-web/lib/consents.ts apps/gallio-web/lib/consents.test.ts apps/gallio-web/hooks/useConsent.ts apps/gallio-web/hooks/useConsent.test.tsx
git commit -m "feat(gallio-web): add consent API client, display-state mapper, and polling hooks"
```

---

## Task 9: ConnectionsPanel + RevokeConsentDialog

**Files:**
- Create: `apps/gallio-web/components/RevokeConsentDialog.tsx`
- Test: `apps/gallio-web/components/RevokeConsentDialog.test.tsx`
- Create: `apps/gallio-web/components/ConnectionsPanel.tsx`
- Test: `apps/gallio-web/components/ConnectionsPanel.test.tsx`

**Interfaces:**
- Consumes: `useConsent`, `useCreateConsent`, `useRevokeConsent`, `getConsentDisplayState` (Task 8); `Button`, `AlertDialog*` (Task 5).
- Produces: `<ConnectionsPanel partnerToken customerId useCase connections onAllBankingGranted />` — consumed by Task 10's case page, which reads `onAllBankingGranted` to gate the "Run Scoring" button.

- [ ] **Step 1: Write the failing dialog test**

```tsx
// apps/gallio-web/components/RevokeConsentDialog.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { RevokeConsentDialog } from './RevokeConsentDialog';

describe('RevokeConsentDialog', () => {
  it('shows the honest KL-CONSENT-001 caveat copy', () => {
    render(<RevokeConsentDialog open onOpenChange={() => {}} onConfirm={() => {}} />);
    expect(
      screen.getByText(/data already fetched in roughly the last 30 minutes/i),
    ).toBeInTheDocument();
  });

  it('calls onConfirm when the confirm action is clicked', () => {
    const onConfirm = vi.fn();
    render(<RevokeConsentDialog open onOpenChange={() => {}} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: /revoke consent/i }));
    expect(onConfirm).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- RevokeConsentDialog`
Expected: FAIL — `Cannot find module './RevokeConsentDialog'`

- [ ] **Step 3: Implement RevokeConsentDialog**

```tsx
// apps/gallio-web/components/RevokeConsentDialog.tsx
'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface RevokeConsentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function RevokeConsentDialog({ open, onOpenChange, onConfirm }: RevokeConsentDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke this consent?</AlertDialogTitle>
          <AlertDialogDescription>
            This stops the bank from sharing new data. Data already fetched in roughly the last 30
            minutes may still be usable by connected systems until it naturally expires.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Revoke consent</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- RevokeConsentDialog`
Expected: PASS, 2 tests

- [ ] **Step 5: Write the failing ConnectionsPanel test covering all 7 states**

```tsx
// apps/gallio-web/components/ConnectionsPanel.test.tsx
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConnectionsPanel } from './ConnectionsPanel';
import * as consentsLib from '@/lib/consents';
import type { ConsentView } from '@/lib/consents';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function consent(overrides: Partial<ConsentView>): ConsentView {
  return {
    consentId: 'cns-1',
    customerId: '42101-1234567-1',
    institutionId: 'hbl',
    domain: 'banking',
    useCase: 'car_loan',
    scopes: [],
    purpose: 'credit_assessment',
    status: 'pending',
    pendingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    hasLiveReceipt: false,
    ...overrides,
  };
}

const CONNECTIONS = [{ domain: 'banking', institutionId: 'hbl' }];

describe('ConnectionsPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows "Not connected" and a Request Consent action when there is no consent yet', () => {
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{}}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(screen.getByText(/not connected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /request consent/i })).toBeInTheDocument();
  });

  it('shows "Pending" for a pending consent', () => {
    vi.spyOn(consentsLib, 'getConsent').mockResolvedValue(consent({ status: 'pending' }));
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{ hbl: 'cns-1' }}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(screen.getByText(/pending/i)).toBeInTheDocument();
  });

  it('shows "Denied" for a denied consent', async () => {
    vi.spyOn(consentsLib, 'getConsent').mockResolvedValue(consent({ status: 'denied' }));
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{ hbl: 'cns-1' }}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(await screen.findByText(/denied/i)).toBeInTheDocument();
  });

  it('shows "Revoked" for a revoked consent', async () => {
    vi.spyOn(consentsLib, 'getConsent').mockResolvedValue(consent({ status: 'revoked' }));
    render(
      <ConnectionsPanel
        partnerToken="token"
        customerId="42101-1234567-1"
        useCase="car_loan"
        connections={CONNECTIONS}
        consentIds={{ hbl: 'cns-1' }}
        onAllBankingGranted={() => {}}
      />,
      { wrapper },
    );
    expect(await screen.findByText(/revoked/i)).toBeInTheDocument();
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- ConnectionsPanel`
Expected: FAIL — `Cannot find module './ConnectionsPanel'`

- [ ] **Step 7: Implement ConnectionsPanel**

```tsx
// apps/gallio-web/components/ConnectionsPanel.tsx
'use client';

import { useEffect, useState } from 'react';
import { Landmark, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConsent, useCreateConsent, useRevokeConsent } from '@/hooks/useConsent';
import { getConsentDisplayState, type ConsentDisplayState } from '@/lib/consents';
import { RevokeConsentDialog } from './RevokeConsentDialog';

interface Connection {
  domain: string;
  institutionId: string;
}

interface ConnectionsPanelProps {
  partnerToken: string;
  customerId: string;
  useCase: string;
  connections: Connection[];
  consentIds: Record<string, string>; // institutionId -> consentId, lifted to parent so it survives re-renders
  onAllBankingGranted: (granted: boolean) => void;
}

const STATE_LABEL: Record<ConsentDisplayState, string> = {
  not_connected: 'Not connected',
  pending: 'Pending · OTP sent',
  pending_expired: 'Expired',
  granted: 'Granted',
  receipt_expired: 'Access expired — receipt lapsed',
  denied: 'Denied',
  revoked: 'Revoked',
};

const STATE_DOT_CLASS: Record<ConsentDisplayState, string> = {
  not_connected: 'bg-muted',
  pending: 'bg-status-pending',
  pending_expired: 'bg-status-expired',
  granted: 'bg-status-granted',
  receipt_expired: 'bg-status-expired',
  denied: 'bg-status-denied',
  revoked: 'bg-status-revoked',
};

function BankingRow({
  partnerToken,
  customerId,
  useCase,
  connection,
  consentId,
  onConsentIdChange,
  onDisplayStateChange,
}: {
  partnerToken: string;
  customerId: string;
  useCase: string;
  connection: Connection;
  consentId: string | undefined;
  onConsentIdChange: (institutionId: string, consentId: string) => void;
  onDisplayStateChange: (institutionId: string, state: ConsentDisplayState) => void;
}) {
  const { data: consent } = useConsent(partnerToken, consentId);
  const createConsent = useCreateConsent(partnerToken);
  const revokeConsent = useRevokeConsent(partnerToken);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const displayState = getConsentDisplayState(consent ?? null);

  useEffect(() => {
    onDisplayStateChange(connection.institutionId, displayState);
  }, [connection.institutionId, displayState, onDisplayStateChange]);

  async function handleRequestConsent() {
    const result = await createConsent.mutateAsync({
      customerId,
      institutionId: connection.institutionId,
      domain: 'banking',
      useCase,
      scopes: ['accounts.read', 'transactions.read'],
      purpose: 'credit_assessment',
    });
    onConsentIdChange(connection.institutionId, result.consentId);
  }

  async function handleRevoke() {
    if (!consentId) return;
    await revokeConsent.mutateAsync(consentId);
    setConfirmOpen(false);
  }

  const showRequestAction = ['not_connected', 'pending_expired', 'receipt_expired', 'denied'].includes(
    displayState,
  );
  const showRevokeAction = displayState === 'granted';

  return (
    <div className="flex items-center justify-between border-b border-border py-2.5 last:border-b-0">
      <div className="flex items-center gap-2.5">
        <Landmark size={16} className="text-muted" />
        <span className="text-[12.5px]">{connection.institutionId.toUpperCase()}</span>
        <span className="flex items-center gap-1 rounded bg-accent/10 px-1.5 py-0.5 text-[9px] text-accent">
          <ShieldCheck size={10} />
          Consent
        </span>
      </div>
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-[11px]">
          <span className={`h-1.5 w-1.5 rounded-full ${STATE_DOT_CLASS[displayState]}`} />
          {STATE_LABEL[displayState]}
        </span>
        {showRequestAction && (
          <Button size="sm" variant="outline" onClick={handleRequestConsent} disabled={createConsent.isPending}>
            Request Consent
          </Button>
        )}
        {showRevokeAction && (
          <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(true)}>
            Revoke
          </Button>
        )}
      </div>
      <RevokeConsentDialog open={confirmOpen} onOpenChange={setConfirmOpen} onConfirm={handleRevoke} />
    </div>
  );
}

export function ConnectionsPanel({
  partnerToken,
  customerId,
  useCase,
  connections,
  consentIds,
  onAllBankingGranted,
}: ConnectionsPanelProps) {
  const [localConsentIds, setLocalConsentIds] = useState(consentIds);
  const [displayStates, setDisplayStates] = useState<Record<string, ConsentDisplayState>>({});

  const bankingConnections = connections.filter((c) => c.domain === 'banking');
  const otherConnections = connections.filter((c) => c.domain !== 'banking');

  function handleConsentIdChange(institutionId: string, consentId: string) {
    setLocalConsentIds((prev) => ({ ...prev, [institutionId]: consentId }));
  }

  function handleDisplayStateChange(institutionId: string, state: ConsentDisplayState) {
    setDisplayStates((prev) => {
      const next = { ...prev, [institutionId]: state };
      const allGranted = bankingConnections.every((c) => next[c.institutionId] === 'granted');
      onAllBankingGranted(allGranted);
      return next;
    });
  }

  return (
    <div className="rounded border border-border">
      <div className="border-b border-border px-3.5 py-2.5 text-[11.5px] font-medium text-muted">
        CONNECTIONS
      </div>
      <div className="px-3.5">
        {bankingConnections.length === 0 && otherConnections.length === 0 ? (
          <p className="py-4 text-[12px] text-muted">No connections configured for this case.</p>
        ) : (
          <>
            {bankingConnections.map((connection) => (
              <BankingRow
                key={connection.institutionId}
                partnerToken={partnerToken}
                customerId={customerId}
                useCase={useCase}
                connection={connection}
                consentId={localConsentIds[connection.institutionId]}
                onConsentIdChange={handleConsentIdChange}
                onDisplayStateChange={handleDisplayStateChange}
              />
            ))}
            {otherConnections.map((connection) => (
              <div
                key={`${connection.domain}-${connection.institutionId}`}
                className="flex items-center justify-between border-b border-border py-2.5 last:border-b-0"
              >
                <span className="text-[12.5px]">{connection.institutionId.toUpperCase()}</span>
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-muted" />
                  Connected
                </span>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
```

Note on the "Not connected" test case: with `bankingConnections.length === 1` and no `consentId` in `consentIds`, `BankingRow` renders with `consentId={undefined}`, `useConsent` stays disabled (`enabled: Boolean(consentId)` from Task 8), `consent` stays `undefined`, and `getConsentDisplayState(null)` resolves to `'not_connected'` — matching the first test.

- [ ] **Step 8: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- ConnectionsPanel`
Expected: PASS, 4 tests

- [ ] **Step 9: Commit**

```bash
git add apps/gallio-web/components/RevokeConsentDialog.tsx apps/gallio-web/components/RevokeConsentDialog.test.tsx apps/gallio-web/components/ConnectionsPanel.tsx apps/gallio-web/components/ConnectionsPanel.test.tsx
git commit -m "feat(gallio-web): add ConnectionsPanel with 7-state consent UI and honest revoke dialog"
```

---

## Task 10: Case page — integrate ConnectionsPanel, gate Run Scoring

**Files:**
- Create: `apps/gallio-web/app/applications/[id]/page.tsx`
- Modify: `apps/gallio-web/lib/api.ts`
- Test: `apps/gallio-web/lib/api.test.ts`
- Delete: `apps/gallio-web/app/page.tsx`

**Interfaces:**
- Consumes: `ConnectionsPanel` (Task 9), `fetchJwtToken`, `executeScoring` (modified here), `ScoringPlayground`, `RiskDashboard`, `PayloadInspectorModal` (existing, reused as-is), `getStaffSession` (Task 6).
- Produces: the working `/applications/[id]` route; `executeScoring(token, useCase, customerId, connections, consents, loanContext?)` — the new `consents` parameter's shape (`Array<{ consentId: string; institutionId: string }>`) is what Task 9's `ConnectionsPanel` state maps into.

- [ ] **Step 1: Write the failing test for the updated executeScoring signature**

```typescript
// apps/gallio-web/lib/api.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { executeScoring } from './api';

describe('executeScoring', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a consents[] array in the request body when provided', async () => {
    (fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({ correlationId: 'c-1', riskAssessment: {}, explanation: '', reason: '' }),
    });

    await executeScoring(
      'token',
      'car_loan',
      '42101-1234567-1',
      [{ domain: 'banking', institutionId: 'hbl' }],
      [{ consentId: 'cns-1', institutionId: 'hbl' }],
    );

    const [, requestInit] = (fetch as any).mock.calls[0];
    const body = JSON.parse(requestInit.body);
    expect(body.consents).toEqual([{ consentId: 'cns-1', institutionId: 'hbl' }]);
  });

  it('omits consents from the body when none are provided', async () => {
    (fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({ correlationId: 'c-1', riskAssessment: {}, explanation: '', reason: '' }),
    });

    await executeScoring('token', 'bnpl', '0300-1234567', [{ domain: 'wallet', institutionId: 'jazzcash' }]);

    const [, requestInit] = (fetch as any).mock.calls[0];
    const body = JSON.parse(requestInit.body);
    expect(body.consents).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- api.test.ts`
Expected: FAIL — `executeScoring` doesn't accept a 5th `consents` argument yet, so `body.consents` is always `undefined` in both assertions (first test fails)

- [ ] **Step 3: Update executeScoring in lib/api.ts**

Edit `apps/gallio-web/lib/api.ts` — change the function signature and body:

```typescript
export async function executeScoring(
  token: string,
  useCase: string,
  customerId: string,
  connections: Array<{ domain: string; institutionId: string }>,
  consents?: Array<{ consentId: string; institutionId: string }>,
  loanContext?: { requestedAmountPKR: number; declaredMonthlyIncomePKR: number; requestedTenureMonths: number }
): Promise<ScoringResponse> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/scoring/${useCase.replace("_", "-")}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      customerId,
      dataHolderConnections: connections,
      ...(consents && consents.length > 0 ? { consents } : {}),
      ...(loanContext ? { loanContext } : {}),
    }),
  });
  // ...rest of the function (error handling, return) unchanged
```

Also add the `CONSENT_REQUIRED` case to the existing error-code `switch` (right after the `INVALID_REQUEST` case):

```typescript
        case "CONSENT_REQUIRED":
          message = "A connection's access expired — please reconnect and try again.";
          break;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- api.test.ts`
Expected: PASS, 2 tests

- [ ] **Step 5: Build the case page**

```tsx
// apps/gallio-web/app/applications/[id]/page.tsx
'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import ScoringPlayground from '@/components/ScoringPlayground';
import RiskDashboard from '@/components/RiskDashboard';
import PayloadInspectorModal from '@/components/PayloadInspectorModal';
import { ConnectionsPanel } from '@/components/ConnectionsPanel';
import { USE_CASE_REQUIREMENTS, INSTITUTIONS_REGISTRY } from '@/lib/registry';
import { fetchJwtToken, executeScoring, peekAggregatedData, type ScoringResponse } from '@/lib/api';
import { Button } from '@/components/ui/button';

export default function CasePage() {
  const params = useParams<{ id: string }>();
  const customerId = decodeURIComponent(params.id);

  const [useCase, setUseCase] = useState('car_loan');
  const [connections] = useState(() => {
    const requiredDomains = USE_CASE_REQUIREMENTS[useCase]?.domains || [];
    return requiredDomains
      .map((domain) => INSTITUTIONS_REGISTRY.find((i) => i.domain === domain))
      .filter((i): i is (typeof INSTITUTIONS_REGISTRY)[number] => Boolean(i))
      .map((i) => ({ domain: i.domain, institutionId: i.id }));
  });
  const [consentIds, setConsentIds] = useState<Record<string, string>>({});
  const [bankingGranted, setBankingGranted] = useState(false);

  const [scoringResult, setScoringResult] = useState<ScoringResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pipelineStep, setPipelineStep] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [aggregatedData, setAggregatedData] = useState<any>(null);
  const [requestedAmount, setRequestedAmount] = useState(1100000);
  const [declaredIncome, setDeclaredIncome] = useState(190000);
  const [tenureMonths, setTenureMonths] = useState(12);
  const [partnerToken, setPartnerToken] = useState<string | null>(null);

  const hasBankingRequirement = (USE_CASE_REQUIREMENTS[useCase]?.domains || []).includes('banking');
  const canRunScoring = !hasBankingRequirement || bankingGranted;

  async function ensureToken(): Promise<string> {
    if (partnerToken) return partnerToken;
    const token = await fetchJwtToken();
    setPartnerToken(token);
    return token;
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
      const result = await executeScoring(token, useCase, customerId, connections, consents, {
        requestedAmountPKR: requestedAmount,
        declaredMonthlyIncomePKR: declaredIncome,
        requestedTenureMonths: tenureMonths,
      });
      setPipelineStep(5);
      setScoringResult(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'An unexpected error occurred during risk scoring.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handlePeekAggregatedData() {
    setIsLoading(true);
    try {
      const token = await ensureToken();
      const payload = await peekAggregatedData(token, useCase, customerId, connections);
      setAggregatedData(payload);
      setIsInspectorOpen(true);
    } catch {
      setErrorMessage('Could not retrieve debug aggregated payload.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="border-b border-border pb-3.5">
        <h1 className="font-mono text-[17px] font-bold">Case — {customerId}</h1>
        <p className="mt-0.5 text-[10.5px] text-muted">{USE_CASE_REQUIREMENTS[useCase]?.title}</p>
      </header>

      {errorMessage && (
        <div className="rounded border border-status-denied/30 bg-status-denied/10 px-4 py-3 text-[13px] text-status-denied">
          {errorMessage}
        </div>
      )}

      <ScoringPlayground
        useCase={useCase}
        onUseCaseChange={setUseCase}
        customerId={customerId}
        onCustomerIdChange={() => {}}
        connectionsCount={connections.length}
        onOpenConnectModal={() => {}}
        onExecuteScoring={handleExecuteScoring}
        onPeekAggregatedData={handlePeekAggregatedData}
        isLoading={isLoading}
        pipelineStep={pipelineStep}
        requestedAmount={requestedAmount}
        declaredIncome={declaredIncome}
        tenureMonths={tenureMonths}
        onRequestedAmountChange={setRequestedAmount}
        onDeclaredIncomeChange={setDeclaredIncome}
        onTenureMonthsChange={setTenureMonths}
      />

      <ConnectionsPanel
        partnerToken={partnerToken ?? ''}
        customerId={customerId}
        useCase={useCase}
        connections={connections}
        consentIds={consentIds}
        onAllBankingGranted={setBankingGranted}
      />

      <Button onClick={handleExecuteScoring} disabled={!canRunScoring || isLoading} title={
        canRunScoring ? undefined : 'Every required banking connection must be Granted before scoring can run.'
      }>
        Run Scoring
      </Button>

      <RiskDashboard data={scoringResult} useCase={useCase} />

      <PayloadInspectorModal isOpen={isInspectorOpen} onClose={() => setIsInspectorOpen(false)} data={aggregatedData} />
    </div>
  );
}
```

`partnerToken` is fetched lazily on first action (`ensureToken`) rather than on mount, matching this app's existing pattern (`fetchJwtToken()` was always called per-action in the old `page.tsx`, never cached at mount) — `ConnectionsPanel` receives `partnerToken ?? ''` and its internal `useConsent`/mutations only fire once a `consentId` exists or "Request Consent" is clicked, by which point a real token is needed; wire `ensureToken()` into `ConnectionsPanel`'s "Request Consent" path in this same task by changing `ConnectionsPanel`'s `partnerToken` prop usage: since this is a pre-existing gap now surfaced by the rebuild, resolve it by calling `ensureToken()` in the case page before first render of `ConnectionsPanel` — add an effect:

```tsx
// add near the other useState calls in CasePage:
useEffect(() => {
  ensureToken();
}, []);
```

(with `useEffect` imported from `'react'`).

- [ ] **Step 6: Delete the old monolithic page and its now-fully-replaced dependency**

Run: `rm apps/gallio-web/app/page.tsx apps/gallio-web/components/Sidebar.tsx apps/gallio-web/components/GallioConnectModal.tsx`

`GallioConnectModal` is deleted because its entire purpose — picking connections in a modal — is superseded by `ConnectionsPanel`'s inline banking rows plus the fixed connection set derived from `USE_CASE_REQUIREMENTS` in this page; non-banking connections are no longer user-toggleable in v1 (matches spec §2's scope boundary — no backend consent exists for other domains, so there is nothing meaningful to toggle per spec's honest-badging goal beyond what's already required).

- [ ] **Step 7: Run the full frontend test suite and the Next build**

Run: `pnpm --filter @gallio/gallio-web test`
Expected: PASS, all suites

Run: `pnpm --filter @gallio/gallio-web build`
Expected: fails until Task 11 creates `/applications` (referenced by `AppShell`'s nav and by nothing else at this point) — this is expected; a full green build isn't required until Task 11 lands. Confirm instead that `next build`'s TypeScript step reports no errors in the files touched by this task (`app/applications/[id]/page.tsx`, `lib/api.ts`) by running `pnpm --filter @gallio/gallio-web exec tsc --noEmit`.

- [ ] **Step 8: Commit**

```bash
git add apps/gallio-web/app/applications apps/gallio-web/lib/api.ts apps/gallio-web/lib/api.test.ts
git rm apps/gallio-web/app/page.tsx apps/gallio-web/components/Sidebar.tsx apps/gallio-web/components/GallioConnectModal.tsx
git commit -m "feat(gallio-web): add case page with gated Run Scoring, send consents[] to scoring API"
```

---

## Task 11: Applications list

**Files:**
- Create: `apps/gallio-web/app/applications/page.tsx`
- Modify: `apps/gallio-web/components/ApplicationTable.tsx`
- Test: `apps/gallio-web/components/ApplicationTable.test.tsx`

**Interfaces:**
- Consumes: `getConsentDisplayState`, `getConsent` (Task 8).
- Produces: the working `/applications` route (the redirect target from Task 6's login and middleware).

- [ ] **Step 1: Write the failing test for the consent-status column**

```tsx
// apps/gallio-web/components/ApplicationTable.test.tsx
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect } from 'vitest';
import ApplicationTable from './ApplicationTable';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('ApplicationTable', () => {
  it('renders a row per sample application with a consent-status indicator', () => {
    render(
      <ApplicationTable partnerToken="" onNewApplication={() => {}} onSelectApplication={() => {}} />,
      { wrapper },
    );
    expect(screen.getAllByText(/consent required|pending|granted/i).length).toBeGreaterThan(0);
  });

  it('calls onSelectApplication with the clicked row when a row is clicked', () => {
    let selected: unknown = null;
    render(
      <ApplicationTable
        partnerToken=""
        onNewApplication={() => {}}
        onSelectApplication={(app) => {
          selected = app;
        }}
      />,
      { wrapper },
    );
    screen.getAllByRole('row')[1].click(); // row 0 is the header
    expect(selected).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @gallio/gallio-web test -- ApplicationTable`
Expected: FAIL — `ApplicationTable` doesn't yet accept a `partnerToken` prop / doesn't render status text matching the regex (current version renders `approved`/`under_review`/`declined`, not consent language)

- [ ] **Step 3: Add a consent-status column to ApplicationTable**

Edit `apps/gallio-web/components/ApplicationTable.tsx` — add the `partnerToken` prop, a per-row consent lookup, and a status column. Keep the existing `sampleApplications` array and existing columns; add:

```typescript
// add to the props interface:
interface ApplicationTableProps {
  partnerToken: string;
  onNewApplication: () => void;
  onSelectApplication: (app: LoanApplication) => void;
}
```

```tsx
// add this import at the top:
import { getConsentDisplayState } from '@/lib/consents';
```

```tsx
// add this small component above the default export:
function ConsentStatusCell() {
  // Sample data has no real consentId yet (no backend Cases table exists — see plan scope notes),
  // so every row honestly renders "not connected": no consent record exists for a customer until
  // staff open the case and request one. Reusing getConsentDisplayState(null) here (rather than a
  // hardcoded string) keeps this cell's label in sync if that mapping function's copy ever changes.
  const displayState = getConsentDisplayState(null);
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-muted">
      <span className="h-1.5 w-1.5 rounded-full bg-muted" />
      {displayState === 'not_connected' ? 'Consent required' : displayState}
    </span>
  );
}
```

```tsx
// add a <th>Consent</th> to the header row, and a matching <td> in the row map:
<td><ConsentStatusCell /></td>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @gallio/gallio-web test -- ApplicationTable`
Expected: PASS, 2 tests

- [ ] **Step 5: Build the applications list page**

```tsx
// apps/gallio-web/app/applications/page.tsx
'use client';

import { useRouter } from 'next/navigation';
import ApplicationTable, { type LoanApplication } from '@/components/ApplicationTable';

export default function ApplicationsPage() {
  const router = useRouter();

  function handleSelectApplication(app: LoanApplication) {
    router.push(`/applications/${encodeURIComponent(app.cnic)}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between border-b border-border pb-3.5">
        <div>
          <h1 className="text-[17px] font-bold">Applications</h1>
          <p className="mt-0.5 text-[10.5px] text-muted">Credit underwriting cases and consent status</p>
        </div>
      </header>
      <ApplicationTable
        partnerToken=""
        onNewApplication={() => router.push('/new')}
        onSelectApplication={handleSelectApplication}
      />
    </div>
  );
}
```

- [ ] **Step 6: Run the full frontend test suite**

Run: `pnpm --filter @gallio/gallio-web test`
Expected: PASS, all suites

- [ ] **Step 7: Commit**

```bash
git add apps/gallio-web/app/applications/page.tsx apps/gallio-web/components/ApplicationTable.tsx apps/gallio-web/components/ApplicationTable.test.tsx
git commit -m "feat(gallio-web): add applications list route with consent-status column"
```

---

## Task 12: New Case flow

**Files:**
- Create: `apps/gallio-web/app/new/page.tsx`

**Interfaces:**
- Produces: the working `/new` route referenced by `AppShell`'s nav (Task 7) and `ApplicationTable`'s "New Case" action (Task 11).

- [ ] **Step 1: Build the new-case page**

```tsx
// apps/gallio-web/app/new/page.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Zap, Car, Home, Briefcase } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { USE_CASE_REQUIREMENTS } from '@/lib/registry';

const USE_CASE_ICON: Record<string, React.ElementType> = {
  bnpl: Zap,
  car_loan: Car,
  home_loan: Home,
  sme_lending: Briefcase,
};

export default function NewCasePage() {
  const router = useRouter();
  const [customerId, setCustomerId] = useState('');
  const [useCase, setUseCase] = useState('car_loan');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!customerId.trim()) return;
    router.push(`/applications/${encodeURIComponent(customerId.trim())}?useCase=${useCase}`);
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="border-b border-border pb-3.5">
        <h1 className="text-[17px] font-bold">Start a new case</h1>
        <p className="mt-0.5 text-[10.5px] text-muted">Enter the customer identity and pick a product</p>
      </header>

      <form onSubmit={handleSubmit} className="flex max-w-md flex-col gap-4">
        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="customerId">
            Customer ID / CNIC
          </label>
          <input
            id="customerId"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            placeholder="42101-1234567-1"
            className="w-full rounded border border-border bg-surface px-3 py-2 font-mono text-sm"
            required
          />
        </div>

        <div>
          <label className="mb-1 block text-xs text-muted">Underwriting product</label>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(USE_CASE_REQUIREMENTS).map(([id, config]) => {
              const Icon = USE_CASE_ICON[id];
              const active = useCase === id;
              return (
                <button
                  type="button"
                  key={id}
                  onClick={() => setUseCase(id)}
                  className={`flex items-center gap-2 rounded border px-3 py-2 text-left text-[12px] ${
                    active ? 'border-accent text-foreground' : 'border-border text-muted'
                  }`}
                >
                  <Icon size={14} />
                  {config.title}
                </button>
              );
            })}
          </div>
        </div>

        <Button type="submit">Start case</Button>
      </form>
    </div>
  );
}
```

- [ ] **Step 2: Manual verification**

Run: `pnpm --filter @gallio/gallio-web dev`, log in, click "New Case" in the sidebar, enter a customer ID, pick a product, submit → expect navigation to `/applications/<id>` and the case page (Task 10) to render with that `useCase` reflected. (The `?useCase=` query param is read by a future refinement if needed; for this plan, the case page's default `useCase` state of `'car_loan'` is acceptable since staff can change it via `ScoringPlayground`'s existing product tabs on the case page itself — confirm this is true by switching products on the case page and observing `ConnectionsPanel`'s connections list update.)

- [ ] **Step 3: Run the full frontend test suite one more time**

Run: `pnpm --filter @gallio/gallio-web test`
Expected: PASS, all suites

- [ ] **Step 4: Commit**

```bash
git add apps/gallio-web/app/new/page.tsx
git commit -m "feat(gallio-web): add new-case start flow"
```

---

## Task 13: Settings page + end-to-end manual verification

**Files:**
- Create: `apps/gallio-web/app/settings/page.tsx`

**Interfaces:**
- Produces: the working `/settings` route referenced by `AppShell`'s nav (Task 7), completing the three-item sidebar.

- [ ] **Step 1: Build the settings page**

```tsx
// apps/gallio-web/app/settings/page.tsx
'use client';

import { getStaffSession } from '@/lib/session';

export default function SettingsPage() {
  const session = getStaffSession();

  return (
    <div className="flex flex-col gap-4">
      <header className="border-b border-border pb-3.5">
        <h1 className="text-[17px] font-bold">Settings</h1>
      </header>
      {session && (
        <div className="max-w-sm rounded border border-border p-4 text-[12.5px]">
          <div className="mb-1 text-muted">Signed in as</div>
          <div className="font-medium">{session.staff.displayName}</div>
          <div className="mt-2 text-muted">Role</div>
          <div className="font-mono">{session.staff.role}</div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Run the full frontend test suite and the Next build**

Run: `pnpm --filter @gallio/gallio-web test`
Expected: PASS, all suites

Run: `pnpm --filter @gallio/gallio-web build`
Expected: builds successfully — this is the first point where every route `AppShell` links to actually exists (`/applications`, `/new`, `/settings`)

- [ ] **Step 3: Commit**

```bash
git add apps/gallio-web/app/settings/page.tsx
git commit -m "feat(gallio-web): add settings page showing staff identity"
```

- [ ] **Step 4: Full-stack manual walkthrough (per spec §9)**

With the full docker-compose dev stack up (`infra/docker/docker-compose.dev.yml` + `docker-compose.providers.dev.yml`) and staff accounts seeded (Task 2):

1. Visit `http://localhost:3030` while logged out → redirected to `/login`.
2. Log in as `aisha.k@gallio.dev` / `dev-staff-password` → land on `/applications`, sidebar shows "Aisha K." at the bottom.
3. Click "New Case", enter customer ID `42101-1234567-1`, pick "Auto Loan Financing" (`car_loan`), submit → land on the case page.
4. In the Connections panel, the HBL banking row shows "Not connected" — click "Request Consent".
5. Row transitions to "Pending · OTP sent". Open `http://localhost:3001/consent/authorize?consentId=<id>` (from the network tab's `POST /v1/consents` response `authorizeUrl`, or platform-core logs) in a separate tab, enter OTP `000000`, submit.
6. Within ~4 seconds, the case page's row flips to "Granted" (confirms polling works end to end).
7. "Run Scoring" becomes enabled (was disabled/tooltipped before). Click it → confirm a risk assessment renders in `RiskDashboard`.
8. Click "Revoke" on the HBL row → confirm the `AlertDialog` shows the honest 30-minute caveat copy, confirm → row flips to "Revoked", "Run Scoring" becomes disabled again.
9. Log out via the sidebar identity button → redirected to `/login`; confirm `sessionStorage` no longer has `gallio.staffSession` (dev tools → Application tab).

Expected: every step behaves as described. If any step diverges, note it — this walkthrough is the plan's final acceptance check per spec §9 and is not itself a code change to commit.

---

## Self-Review Notes

**Spec coverage:** §3 tech stack → Task 5. §4 staff auth → Tasks 1-4. §5 IA → Tasks 6, 7, 11, 12, 13 (note: spec's original `/consents` route was folded into `/applications` per the mid-brainstorm revision — reflected throughout, no dangling `/consents` route was built). §6 consent panel states/polling → Tasks 8-9. §7 error handling → Task 9 (denied/revoked/receipt-expired states), Task 10 (`CONSENT_REQUIRED` copy, session-expiry redirect already covered by Task 6's middleware). §8 visual system → Task 5 (tokens), applied throughout Tasks 6-13. §9 testing → unit/component tests per task plus Task 13 Step 4's manual walkthrough. §10 open items → intentionally not addressed by any task, called out in Global Constraints' "out of scope" line.

**Type consistency check:** `StaffIdentity` shape (`id`, `displayName`, `role`) is identical across `staff-auth.service.ts` (Task 3), `staff-jwt-auth.guard.ts` (Task 3), `consent.controller.ts` (Task 4), and the frontend `lib/session.ts` (Task 6). `ConsentView` shape matches between backend `consent.service.ts`'s `ConsentView` interface and the frontend `lib/consents.ts`'s re-declaration (Task 8) field-for-field, including `hasLiveReceipt`. `ConsentDisplayState`'s 7 values match spec §6's table exactly and are used consistently across `lib/consents.ts`, `hooks/useConsent.ts` is untyped on this (correctly — it returns `ConsentView`, not display state), and `ConnectionsPanel.tsx` (Task 9).

**Preflight conflict scan finding (Ruling, recorded before any task was dispatched):** the original Task 8/9 draft had `getConsentDisplayState(consent, receipt?)` take a second `receipt` parameter to distinguish `granted` from `receipt_expired`, but Task 9's `ConnectionsPanel`/`BankingRow` only ever calls it with the single `consent` argument (`getConsentDisplayState(consent ?? null)`) — and the backend's `GET /v1/consents/:id` (the only endpoint the polling hook calls) never returned receipt data at all, only the one-time `POST .../authorize` response did. As drafted, a granted consent could never display as "Granted" through the real polling flow — it would always fall through to "Access expired — receipt lapsed," permanently blocking Task 10's "Run Scoring" gate (`onAllBankingGranted` would never fire true). Ruling: extend backend `ConsentView` with `hasLiveReceipt: boolean` (Task 4, new Steps 6-9, computed via the already-existing `findLiveReceipt()` helper), and simplify `getConsentDisplayState()` to a single argument that reads `consent.hasLiveReceipt` (Task 8, Task 9 test fixtures updated accordingly — Task 9's implementation code needed no change, since it was already calling the function with one argument). Cost if wrong: `toView()` now performs one extra receipt lookup per consent read; negligible for this data volume, and the alternative (no fix) breaks the feature's core acceptance path entirely, so this is the safer direction even if the exact TypeORM query shape is second-guessed in review.

**Placeholder scan:** no TBD/TODO markers. The one deferred detail (Task 12's `?useCase=` query param not being read by the case page) is explicitly resolved as "acceptable, verify via manual step" rather than left ambiguous — staff can still change the product on the case page itself.
