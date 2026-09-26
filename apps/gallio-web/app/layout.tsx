'use client';

import './globals.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Inter, JetBrains_Mono, Noto_Nastaliq_Urdu } from 'next/font/google';
import { AppShell } from '@/components/AppShell';
import { Toaster } from '@/components/ui/sonner';

// ABL hackathon redesign: Inter for the clean product UI (matches the Taktile/
// Alloy-style reference — see REDESIGN_NOTES.md), weights 400/500/600 only.
// JetBrains Mono is reserved for data references (field paths, technical
// identifiers shown as data, e.g. `bank.salary_credits_6m`) — never for
// amounts, dates, CNICs or IDs, which use the body font with tabular-nums
// (set globally in globals.css). Noto Nastaliq Urdu is loaded only for the
// intake form's Urdu sub-labels and the Urdu explanation toggle.
const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-inter', display: 'swap' });
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], weight: ['400'], variable: '--font-jetbrains-mono', display: 'swap' });
const notoNastaliqUrdu = Noto_Nastaliq_Urdu({ subsets: ['arabic'], weight: ['400', '700'], variable: '--font-noto-nastaliq-urdu', display: 'swap' });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const pathname = usePathname();
  const isLoginRoute = pathname === '/login';

  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} ${notoNastaliqUrdu.variable}`}>
      <body>
        <QueryClientProvider client={queryClient}>
          {isLoginRoute ? children : <AppShell>{children}</AppShell>}
          <Toaster position="bottom-right" />
        </QueryClientProvider>
      </body>
    </html>
  );
}
