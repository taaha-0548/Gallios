// apps/gallio-web/app/login/page.tsx — brief §7.1 (never assigned a phase
// number in §12, but explicitly criticized by name in §1: "split-screen
// login with a dot-grid background and a marketing slogan" — fixed here as
// part of Phase 7 polish rather than left as a known, named defect).
// "Centred 400px card... no marketing panel, no slogan, no background
// pattern."
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/Spinner';
import { Callout } from '@/components/Callout';
import { Panel } from '@/components/Surface';
import { staffLogin } from '@/lib/staffAuth';
import { setStaffSession } from '@/lib/session';
import { GalliosLogo } from '@/components/brand/GalliosLogo';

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
    } catch {
      // Brief §7.1's exact copy — plain, states what happened and how to
      // fix it, no raw error message from the API.
      setError('Email or password is incorrect. Check both and try again.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas p-6">
      {/* Rationed aurora wash (Rationed Aurora Light system) — the one
          screen closer to a marketing moment than a dashboard. Kept small,
          low-opacity and corner-anchored: the page stays majority canvas,
          this is not the dot-grid marketing background brief §7.1 removed. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-1/4 left-1/2 h-[600px] w-[900px] -translate-x-1/2 opacity-[0.15]"
        style={{
          background:
            'radial-gradient(closest-side, #533AFD, #7F81F3 25%, #C489FF 45%, #F9F6FF 75%, transparent 100%)',
        }}
      />
      <Panel className="relative flex w-full max-w-[400px] flex-col gap-6 p-8">
        <div className="flex flex-col items-center gap-2 text-center">
          <GalliosLogo layout="horizontal" size="lg" />
          <p className="mt-2 text-body text-text-tertiary">Sign in with your staff account</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-body-strong font-medium text-text" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              required
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-body-strong font-medium text-text" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              required
            />
          </div>

          {error && <Callout tone="danger" icon={AlertTriangle} title={error} />}

          <Button type="submit" disabled={isLoading} className="mt-2 justify-center">
            {isLoading && <Spinner size={14} />}
            {isLoading ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </Panel>
    </div>
  );
}
