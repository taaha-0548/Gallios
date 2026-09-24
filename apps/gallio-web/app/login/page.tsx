'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/Spinner';
import { staffLogin } from '@/lib/staffAuth';
import { setStaffSession } from '@/lib/session';
import { GallioMark } from '@/components/GallioMark';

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
    <div className="flex min-h-screen bg-background text-foreground">
      <div
        className="relative hidden w-[42%] flex-col justify-between overflow-hidden border-r border-border bg-surface p-10 lg:flex"
        style={{
          backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.05) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-accent/10 text-accent">
            <GallioMark size={18} />
          </div>
          <span className="text-[14px] font-semibold tracking-wide">GALLIO</span>
        </div>
        <div>
          <h2 className="max-w-xs text-[22px] font-semibold leading-tight text-foreground">
            Underwriting, backed by verified consent.
          </h2>
          <p className="mt-3 max-w-xs text-[12.5px] leading-relaxed text-muted">
            Every banking connection in this portal is customer-authorized and auditable — not
            inferred, not assumed.
          </p>
        </div>
        <p className="text-[10.5px] text-muted/70">Gallios Open Finance — staff access only</p>
      </div>

      <div className="flex flex-1 items-center justify-center p-8">
        <form onSubmit={handleSubmit} className="w-full max-w-sm rounded border border-border bg-surface p-8 shadow-panel lg:border-none lg:bg-transparent lg:p-0 lg:shadow-none">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-accent/10 text-accent">
              <GallioMark size={16} />
            </div>
            <span className="text-sm font-semibold tracking-wide">GALLIO</span>
          </div>
          <h1 className="mb-1 text-[19px] font-semibold">Staff sign in</h1>
          <p className="mb-6 text-[12px] text-muted">Enter your credentials to access the ops portal</p>

          <label className="mb-1 block text-xs text-muted" htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mb-4 w-full rounded-sm border border-border bg-background px-3 py-2 text-sm focus:border-accent focus:outline-none"
            required
          />

          <label className="mb-1 block text-xs text-muted" htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mb-4 w-full rounded-sm border border-border bg-background px-3 py-2 text-sm focus:border-accent focus:outline-none"
            required
          />

          {error && <p className="mb-4 text-sm text-status-denied">{error}</p>}

          <Button type="submit" disabled={isLoading} className="w-full justify-center">
            {isLoading && <Spinner size={14} />}
            {isLoading ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>
      </div>
    </div>
  );
}
