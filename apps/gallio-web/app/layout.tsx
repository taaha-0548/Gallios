'use client';

import './globals.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Public_Sans } from 'next/font/google';
import { GeistMono } from 'geist/font/mono';
import { AppShell } from '@/components/AppShell';

// Geist has become a common default in AI-generated/template products, so it
// stopped landing as a differentiator. Public Sans (USWDS's grotesk, built
// for dense civic/compliance data UIs) has real character — a distinctive
// 'a'/'g', a larger x-height — while staying highly legible small, a strong
// fit for a financial-compliance tool. Geist Mono stays for tabular data —
// no compelling reason to change it.
const publicSans = Public_Sans({ subsets: ['latin'], variable: '--font-public-sans', display: 'swap' });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const pathname = usePathname();
  const isLoginRoute = pathname === '/login';

  return (
    <html lang="en" className={`${publicSans.variable} ${GeistMono.variable}`}>
      <body>
        <QueryClientProvider client={queryClient}>
          {isLoginRoute ? children : <AppShell>{children}</AppShell>}
        </QueryClientProvider>
      </body>
    </html>
  );
}
