// apps/gallio-web/app/settings/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { getStaffSession, type StaffSession } from '@/lib/session';
import { USE_CASE_REQUIREMENTS } from '@/lib/registry';
import { Group, Row } from '@/components/Surface';
import { Spinner } from '@/components/Spinner';
import { PageHeader, PageContainer } from '@/components/PageHeader';

const ROLE_LABEL: Record<StaffSession['staff']['role'], string> = {
  underwriter: 'Underwriter',
  ops_admin: 'Ops Admin',
};

export default function SettingsPage() {
  // See AppShell.tsx for why session state is deferred to post-mount rather than
  // read directly in render — sessionStorage is unavailable during SSR.
  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    setSession(getStaffSession());
  }, []);

  return (
    <PageContainer>
      <PageHeader title="Settings" />

      {!session && (
        <div className="flex items-center justify-center gap-2 py-24 text-body text-text-tertiary">
          <Spinner size={16} />
          Loading...
        </div>
      )}

      {session && (
        <div className="flex max-w-3xl flex-col gap-6">
          <Group>
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-title-sm font-semibold text-accent-text">
                {session.staff.displayName
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)}
              </div>
              <div>
                {/* Focal point of this page — "who am I" — sized up from the rest of the page. */}
                <div className="text-title font-semibold text-text">{session.staff.displayName}</div>
                <div className="mt-1 text-body text-text-tertiary">{ROLE_LABEL[session.staff.role]}</div>
              </div>
            </div>
          </Group>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <Group title="Session">
              <dl className="flex flex-col gap-3 text-body">
                <div className="flex items-center justify-between">
                  <dt className="text-text-tertiary">Staff ID</dt>
                  <dd className="font-mono text-text">{session.staff.id}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-text-tertiary">Role</dt>
                  <dd className="font-mono text-text">{session.staff.role}</dd>
                </div>
              </dl>
              <p className="text-caption text-text-tertiary">
                Your session stays active until you sign out or close this browser tab.
              </p>
            </Group>

            <Group title="Workspace">
              <p className="text-body text-text-tertiary">Underwriting products available in this portal:</p>
              <div>
                {Object.values(USE_CASE_REQUIREMENTS).map((product) => (
                  <Row key={product.title}>
                    <span className="text-body text-text">{product.title}</span>
                    <span className="font-mono text-caption text-text-tertiary">{product.domains.length} domains</span>
                  </Row>
                ))}
              </div>
            </Group>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
