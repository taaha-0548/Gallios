'use client';

import './globals.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { IBM_Plex_Sans, IBM_Plex_Mono, Noto_Nastaliq_Urdu } from 'next/font/google';
import { AppShell } from '@/components/AppShell';
import { Toaster } from '@/components/ui/sonner';

// Switched from Inter/JetBrains Mono to IBM Plex Sans/Mono (2026-09-28) to
// match the approved gallios-case-decision.html mockup, which loads exactly
// these two families — see REDESIGN_NOTES.md "Case decision screen rebuild".
// IBM Plex Mono is reserved for data references (field paths, technical
// identifiers shown as data, e.g. `bank.salary_credits_6m`) — never for
// amounts, dates, CNICs or IDs, which use the body font with tabular-nums
// (set globally in globals.css). Noto Nastaliq Urdu is loaded only for the
// intake form's Urdu sub-labels and the Urdu explanation toggle.
const ibmPlexSans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-ibm-plex-sans', display: 'swap' });
const ibmPlexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400'], variable: '--font-ibm-plex-mono', display: 'swap' });
const notoNastaliqUrdu = Noto_Nastaliq_Urdu({ subsets: ['arabic'], weight: ['400', '700'], variable: '--font-noto-nastaliq-urdu', display: 'swap' });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const pathname = usePathname();
  const isLoginRoute = pathname === '/login';

  return (
    <html lang="en" className={`${ibmPlexSans.variable} ${ibmPlexMono.variable} ${notoNastaliqUrdu.variable}`}>
      <body>
        <QueryClientProvider client={queryClient}>
          {isLoginRoute ? children : <AppShell>{children}</AppShell>}
          <Toaster position="bottom-right" />
        </QueryClientProvider>
      </body>
    </html>
  );
}
