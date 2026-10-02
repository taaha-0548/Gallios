'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Home,
  ListChecks,
  FilePlus,
  Workflow,
  BarChart3,
  ShieldCheck,
  Settings,
  ChevronsUpDown,
  LogOut,
  Search,
  MessageSquare,
  History,
} from 'lucide-react';
import { FullScreenLoader, LOADER_MIN_MS } from '@/components/FullScreenLoader';
import { getStaffSession, clearStaffSession, type StaffSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { GalliosLogo } from '@/components/brand/GalliosLogo';
import { CaseTopBarMeta } from '@/components/case/CaseTopBarMeta';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// Icon rail — brief §4. Home and Queue both currently resolve through
// /applications (the root `/` redirects there until Phase 3 builds a real
// Home dashboard — see REDESIGN_NOTES.md "Screens not yet migrated"), so
// they're kept as two distinct entries now rather than merged, since their
// destinations diverge as soon as Home exists.
const RAIL_ITEMS = [
  { href: '/', label: 'Home', short: 'Home', icon: Home },
  { href: '/applications', label: 'Queue', short: 'Queue', icon: ListChecks },
  { href: '/new', label: 'New application', short: 'New', icon: FilePlus },
  { href: '/flow', label: 'Decision flow', short: 'Flow', icon: Workflow },
  { href: '/analytics', label: 'Analytics', short: 'Stats', icon: BarChart3 },
  { href: '/consents', label: 'Consents', short: 'Consents', icon: ShieldCheck },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  // On a case page (/applications/APP-...) the top bar also shows the breadcrumb, policy version and status.
  const caseMatch = pathname.match(/^\/applications\/([^/]+)$/);
  const caseId = caseMatch ? decodeURIComponent(caseMatch[1]) : null;
  // getStaffSession() reads sessionStorage, which is unavailable during SSR (returns null there)
  // but may hold a real session on the client — reading it directly in render would make the
  // server-rendered HTML and the client's first paint disagree on whether the logout button
  // exists. Deferring to post-mount state keeps the first client render matching SSR.
  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    const found = getStaffSession();
    if (found) {
      setSession(found);
      return;
    }
    // The server let this request through on the "has session" cookie, but this tab holds no
    // session (a new tab, or a browser restart: the cookie outlives sessionStorage). Without it
    // there is no profile or sign-out, so drop the stale cookie and sign in again.
    clearStaffSession();
    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [signingOut, setSigningOut] = useState(false);

  function handleLogout() {
    clearStaffSession();
    setSigningOut(true);
    setTimeout(() => router.push('/login'), LOADER_MIN_MS);
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-canvas text-text">
      {signingOut && (
        <div className="fixed inset-0 z-50">
          <FullScreenLoader label="Signing you out" />
        </div>
      )}
      {/* Top bar — brief §4. Only the product mark and the three chrome icon
          buttons live here for now; the per-page breadcrumb, version pill,
          status chip and primary action in the brief's mock belong to
          bespoke page headers (PageHeader for list pages, CaseHeader for the
          case workspace) built in later phases, not this persistent shell.
          Search/comments/history are inert placeholders (no behavior wired
          yet), see REDESIGN_NOTES.md. */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-surface px-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <GalliosLogo size="sm" href="/" />
          {caseId && <CaseTopBarMeta caseId={caseId} />}
        </div>
        <div className="flex items-center gap-1">
          {[
            { icon: Search, label: 'Search' },
            { icon: MessageSquare, label: 'Comments' },
            { icon: History, label: 'History' },
          ].map(({ icon: Icon, label }) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              className="flex h-10 w-10 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:h-8 md:w-8"
            >
              <Icon size={16} strokeWidth={1.75} />
            </button>
          ))}
          {session && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  aria-label="Account menu"
                  className="ml-1 flex h-10 w-10 items-center justify-center md:hidden"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-subtle text-caption font-semibold text-accent">
                    {initials(session.staff.displayName)}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <AccountMenuContent session={session} side="bottom" align="end" onSettings={() => router.push('/settings')} onLogout={handleLogout} />
            </DropdownMenu>
          )}
        </div>
      </header>

      <div className="relative flex flex-1">
        {/* Fixed-width spacer reserves the collapsed rail's space in the flex
            layout so `main` never reflows, the actual rail below is
            absolutely positioned on top of it and only its width changes on
            hover (brief-compliant collapsed state, expands to show full
            labels without shifting page content). */}
        <div className="hidden w-14 shrink-0 md:block" />
        <aside className="group/rail absolute inset-y-0 left-0 z-20 hidden w-14 flex-col md:flex items-center overflow-hidden border-r border-border bg-surface py-3 transition-[width] duration-150 ease-out hover:w-52 hover:items-stretch hover:px-3 hover:shadow-float">
          <nav className="flex w-full flex-col items-center gap-1 group-hover/rail:items-stretch">
            {RAIL_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-label={label}
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center overflow-hidden rounded-md transition-colors group-hover/rail:w-full group-hover/rail:px-2.5',
                    active ? 'bg-accent-subtle text-accent' : 'text-text-tertiary hover:bg-surface-muted hover:text-text',
                  )}
                >
                  {/* Icon lives in its own fixed 36px slot so its position never
                      depends on the label's width, letting flexbox center
                      icon+label as one unit (the original approach) clipped
                      the icon itself out of view once the label's full-width
                      nowrap text overflowed the collapsed 36px row. */}
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center">
                    <Icon size={16} strokeWidth={1.75} />
                  </span>
                  <span className="max-w-0 overflow-hidden whitespace-nowrap text-body-strong font-medium opacity-0 transition-all duration-150 group-hover/rail:ml-1 group-hover/rail:max-w-[160px] group-hover/rail:opacity-100">
                    {label}
                  </span>
                </Link>
              );
            })}
          </nav>

          {session && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  aria-label="Account menu"
                  className="mt-auto flex h-9 w-9 shrink-0 items-center self-center overflow-hidden rounded-full transition-colors hover:opacity-90 group-hover/rail:w-full group-hover/rail:self-stretch group-hover/rail:rounded-md"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption font-semibold text-accent">
                    {initials(session.staff.displayName)}
                  </span>
                  <span className="max-w-0 overflow-hidden whitespace-nowrap text-body-strong font-medium text-text opacity-0 transition-all duration-150 group-hover/rail:ml-1 group-hover/rail:max-w-[160px] group-hover/rail:opacity-100">
                    {session.staff.displayName}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <AccountMenuContent session={session} side="right" align="start" onSettings={() => router.push('/settings')} onLogout={handleLogout} />
            </DropdownMenu>
          )}
        </aside>

        <main className="min-w-0 flex-1 overflow-auto pb-16 md:pb-0">{children}</main>
      </div>

      {/* Phones: the rail becomes a bottom tab bar, within thumb reach. */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {RAIL_ITEMS.map(({ href, short, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-14 flex-col items-center justify-center gap-0.5 text-caption font-medium transition-colors',
                active ? 'text-accent' : 'text-text-tertiary',
              )}
            >
              <Icon size={18} strokeWidth={1.75} />
              {short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);
}

function AccountMenuContent({
  session,
  side,
  align,
  onSettings,
  onLogout,
}: {
  session: StaffSession;
  side: 'right' | 'bottom';
  align: 'start' | 'end';
  onSettings: () => void;
  onLogout: () => void;
}) {
  return (
    <DropdownMenuContent align={align} side={side} className="w-[190px]">
      <DropdownMenuLabel className="font-normal">
        <div className="text-body-strong text-text">{session.staff.displayName}</div>
        <div className="mt-0.5 text-caption text-text-tertiary">{session.staff.role}</div>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onSettings}>
        <Settings size={14} strokeWidth={1.75} />
        Settings
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={onLogout}>
        <LogOut size={14} strokeWidth={1.75} />
        Log out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}
