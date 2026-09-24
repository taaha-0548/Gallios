// apps/gallio-web/app/settings/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { getStaffSession, type StaffSession } from '@/lib/session';
import { USE_CASE_REQUIREMENTS } from '@/lib/registry';
import { Group, Row } from '@/components/Surface';
import { Spinner } from '@/components/Spinner';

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
    <div className="flex flex-col gap-4">
      <header className="border-b border-border pb-3.5">
        <h1 className="text-[17px] font-bold">Settings</h1>
      </header>

      {!session && (
        <div className="flex items-center justify-center gap-2 py-24 text-[12.5px] text-muted">
          <Spinner size={16} />
          Loading...
        </div>
      )}

      {session && (
        <div className="flex max-w-3xl flex-col gap-6">
          <Group>
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[18px] font-semibold text-accent">
                {session.staff.displayName
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)}
              </div>
              <div>
                {/* Focal point of this page — "who am I" — sized up from the
                    rest of the page's 12-15px range. */}
                <div className="text-display-sm font-semibold text-foreground">
                  {session.staff.displayName}
                </div>
                <div className="mt-1 text-[12.5px] text-muted">{ROLE_LABEL[session.staff.role]}</div>
              </div>
            </div>
          </Group>

          <div className="grid grid-cols-2 gap-6">
            <Group title="Session">
              <dl className="flex flex-col gap-3 text-[12.5px]">
                <div className="flex items-center justify-between">
                  <dt className="text-muted">Staff ID</dt>
                  <dd className="font-mono text-foreground">{session.staff.id}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted">Role</dt>
                  <dd className="font-mono text-foreground">{session.staff.role}</dd>
                </div>
              </dl>
              <p className="text-[11px] text-muted">
                Your session stays active until you sign out or close this browser tab.
              </p>
            </Group>

            <Group title="Workspace">
              <p className="text-[12.5px] text-muted">Underwriting products available in this portal:</p>
              <div>
                {Object.values(USE_CASE_REQUIREMENTS).map((product) => (
                  <Row key={product.title}>
                    <span className="text-[12.5px] text-foreground">{product.title}</span>
                    <span className="font-mono text-[11px] text-muted">{product.domains.length} domains</span>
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
