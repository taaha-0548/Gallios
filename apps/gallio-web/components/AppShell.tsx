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
import { getStaffSession, clearStaffSession, type StaffSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { GallioMark } from '@/components/GallioMark';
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
  { href: '/', label: 'Home', icon: Home },
  { href: '/applications', label: 'Queue', icon: ListChecks },
  { href: '/new', label: 'New application', icon: FilePlus },
  { href: '/flow', label: 'Decision flow', icon: Workflow },
  { href: '/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/consents', label: 'Consents', icon: ShieldCheck },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  // getStaffSession() reads sessionStorage, which is unavailable during SSR (returns null there)
  // but may hold a real session on the client — reading it directly in render would make the
  // server-rendered HTML and the client's first paint disagree on whether the logout button
  // exists. Deferring to post-mount state keeps the first client render matching SSR.
  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    setSession(getStaffSession());
  }, []);

  function handleLogout() {
    clearStaffSession();
    router.push('/login');
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-text">
      {/* Top bar — brief §4. Only the product mark and the three chrome icon
          buttons live here for now; the per-page breadcrumb, version pill,
          status chip and primary action in the brief's mock belong to
          bespoke page headers (PageHeader for list pages, CaseHeader for the
          case workspace) built in later phases, not this persistent shell.
          Search/comments/history are inert placeholders (no behavior wired
          yet) — see REDESIGN_NOTES.md. */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-surface px-4">
        <div className="flex items-baseline gap-1.5">
          <GallioMark size={15} className="translate-y-[1.5px] text-accent" />
          <span className="text-body-strong font-semibold tracking-wide">Gallios</span>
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
              className="flex h-8 w-8 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Icon size={16} strokeWidth={1.75} />
            </button>
          ))}
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="flex w-14 shrink-0 flex-col items-center border-r border-border bg-surface py-3">
          <nav className="flex flex-col items-center gap-1">
            {RAIL_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-label={label}
                  title={label}
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    active ? 'bg-accent-subtle text-accent' : 'text-text-tertiary hover:bg-surface-muted hover:text-text',
                  )}
                >
                  <Icon size={16} strokeWidth={1.75} />
                </Link>
              );
            })}
          </nav>

          {session && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  aria-label="Account menu"
                  className="mt-auto flex h-9 w-9 items-center justify-center rounded-full bg-accent-subtle text-caption font-semibold text-accent hover:opacity-90"
                >
                  {session.staff.displayName
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="right" className="w-[190px]">
                <DropdownMenuLabel className="font-normal">
                  <div className="text-body-strong text-text">{session.staff.displayName}</div>
                  <div className="mt-0.5 text-caption text-text-tertiary">{session.staff.role}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => router.push('/settings')}>
                  <Settings size={14} strokeWidth={1.75} />
                  Settings
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={handleLogout}>
                  <LogOut size={14} strokeWidth={1.75} />
                  Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </aside>

        <main className="flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
