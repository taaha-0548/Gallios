// apps/gallio-web/lib/fonts.ts — Instrument Sans is loaded here, isolated
// from app/layout.tsx's font setup, because it is used by exactly one thing:
// the "gallios" wordmark in components/brand/GalliosLogo.tsx. Every other
// screen keeps Inter (see app/layout.tsx) — this is not a second UI font.
import { Instrument_Sans } from 'next/font/google';

export const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['600'],
  variable: '--font-instrument-sans',
  display: 'swap',
});
