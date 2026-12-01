'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, FilePlus, Settings, ChevronsUpDown, LogOut, ShieldCheck } from 'lucide-react';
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

const NAV_ITEMS = [
  { href: '/applications', label: 'Applications', icon: LayoutDashboard },
  { href: '/new', label: 'New Application', icon: FilePlus },
  { href: '/audit', label: 'Audit Ledger', icon: ShieldCheck },
  { href: '/settings', label: 'Settings', icon: Settings },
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
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="flex w-[208px] flex-col border-r border-border bg-surface/40 p-3">
        {/* Mark and wordmark share a baseline directly — no icon-in-a-box
            container, the default lockup every logo generator produces. */}
        <div className="flex items-baseline gap-1.5 px-1 pb-7">
          <GallioMark size={15} className="translate-y-[1.5px] text-accent" />
          <span className="text-[13.5px] font-semibold tracking-[0.12em]">GALLIO</span>
        </div>
        <div className="mb-2 px-2.5 text-[10px] font-medium uppercase tracking-wide text-muted/70">
          Workspace
        </div>
        <nav className="flex flex-col gap-0.5">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[12.5px] transition-colors',
                  active ? 'text-foreground' : 'text-muted hover:text-foreground',
                )}
              >
                <span className={cn('h-[3px] w-[3px] shrink-0 rounded-full', active ? 'bg-accent' : 'bg-transparent')} />
                <Icon size={15} className={active ? 'text-accent' : undefined} />
                <span className={active ? 'font-medium' : undefined}>{label}</span>
              </Link>
            );
          })}
        </nav>
        {session && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="mt-auto flex items-center gap-2 rounded border-t border-border pt-3 text-left hover:opacity-90">
                <div className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] font-semibold text-accent">
                  {session.staff.displayName
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)}
                </div>
                <span className="flex-1 text-[11.5px] text-foreground">{session.staff.displayName}</span>
                <ChevronsUpDown size={13} className="text-muted" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-[190px]">
              <DropdownMenuLabel className="font-normal">
                <div className="text-[12px] font-medium text-foreground">{session.staff.displayName}</div>
                <div className="mt-0.5 font-mono text-[10.5px] text-muted">{session.staff.role}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.push('/settings')}>
                <Settings size={14} />
                Settings
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={handleLogout}>
                <LogOut size={14} />
                Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </aside>
      <main className="flex-1 overflow-auto p-5">{children}</main>
    </div>
  );
}
