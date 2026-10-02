// apps/gallio-web/app/login/page.tsx — brief §7.1. Two columns on wide
// screens: a plain tinted panel saying what Gallios is (no gradient, no
// slogan, only screens that actually exist), and the sign-in form. Below lg
// the panel drops away and the form stands alone with the logo above it.
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/Spinner';
import { FullScreenLoader, LOADER_MIN_MS } from '@/components/FullScreenLoader';
import { Callout } from '@/components/Callout';
import { staffLogin } from '@/lib/staffAuth';
import { setStaffSession } from '@/lib/session';
import { GalliosLogo } from '@/components/brand/GalliosLogo';

const WORKSPACE_SECTIONS = [
  { name: 'Queue', description: 'Every open application, oldest and most urgent first.' },
  { name: 'Decision flow', description: 'The policy each case runs through, step by step.' },
  { name: 'Consents', description: 'What each customer agreed to share, and until when.' },
  { name: 'Analytics', description: 'How a policy change would have decided past cases.' },
];

const INPUT_CLASS =
  'h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30';

// Where to go after signing in: the page that sent us here, if it is a path on this site.
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/applications';
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const session = await staffLogin(email, password);
      setStaffSession(session);
      setSignedIn(true);
      await new Promise((resolve) => setTimeout(resolve, LOADER_MIN_MS));
      router.push(nextPath());
    } catch (err) {
      // fetch() only throws a TypeError when the request never got a
      // response (server down, wrong URL, CORS). Telling that apart from a
      // rejected login matters: "incorrect password" for a dead backend sends
      // people debugging credentials that were fine.
      setError(
        err instanceof TypeError
          ? 'Cannot reach the server. Check that the backend is running and try again.'
          : 'Email or password is incorrect. Check both and try again.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  // Hold the brand loader until the workspace takes over, instead of a frozen form.
  if (signedIn) return <FullScreenLoader label="Signing you in" />;

  return (
    <div className="flex min-h-[100dvh] bg-canvas">
      <aside className="hidden flex-col justify-between border-r border-border bg-accent-subtle p-12 lg:flex lg:w-[46%]">
        <GalliosLogo layout="horizontal" size="md" />

        <div className="flex max-w-md flex-col gap-10">
          <p className="text-figure font-semibold text-text">Review, score and decide credit applications in one workspace.</p>
          <dl className="flex flex-col gap-4">
            {WORKSPACE_SECTIONS.map((s) => (
              <div key={s.name}>
                <dt className="text-body-strong font-medium text-text">{s.name}</dt>
                <dd className="text-body text-text-secondary">{s.description}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="text-caption text-text-tertiary">For authorised Gallios staff.</p>
      </aside>

      <main className="flex flex-1 items-center justify-center p-6">
        <div className="flex w-full max-w-[360px] flex-col gap-8">
          <div className="flex flex-col gap-6">
            <div className="lg:hidden">
              <GalliosLogo layout="horizontal" size="md" />
            </div>
            <div className="flex flex-col gap-1">
              <h1 className="text-title font-semibold text-text">Sign in</h1>
              <p className="text-body text-text-tertiary">Use your staff account.</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <label className="text-body-strong font-medium text-text" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={INPUT_CLASS}
                required
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-body-strong font-medium text-text" htmlFor="password">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${INPUT_CLASS} pr-10`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-md text-text-tertiary hover:text-text"
                >
                  {showPassword ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                </button>
              </div>
            </div>

            {error && <Callout tone="danger" icon={AlertTriangle} title={error} />}

            <Button type="submit" disabled={isLoading} className="mt-2 justify-center">
              {isLoading && <Spinner size={14} />}
              {isLoading ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
