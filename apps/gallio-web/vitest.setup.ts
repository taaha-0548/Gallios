import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// jsdom has no ResizeObserver — both @xyflow/react (the decision-flow canvas,
// Phase 5) and Recharts' ResponsiveContainer (every chart since Phase 3) use
// it internally. This is the standard, documented fix for testing either
// library under jsdom, not a workaround specific to this app.
class ResizeObserverPolyfill {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverPolyfill;

// jsdom also has no window.matchMedia — usePrefersReducedMotion (Phase 7)
// calls it to respect prefers-reduced-motion for the flow canvas's
// duration-based pan/zoom. Same standard-fix rationale as ResizeObserver
// above: found by running the existing DecisionTab render test and watching
// it fail with "window.matchMedia is not a function" after adding the hook.
window.matchMedia =
  window.matchMedia ||
  ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));

// next/font/google's real runtime file is an empty stub — Next only makes it
// work through its own webpack/SWC build pipeline, which Vitest doesn't run.
// Nothing happened to exercise this before (no test renders app/layout.tsx,
// the only place font loaders were called), but components/brand/GalliosLogo
// now calls one eagerly at module-import time via lib/fonts.ts, and any
// future layout-level test would hit the same thing. A Proxy stub covers
// every font name (Inter, IBM_Plex_Sans, Instrument_Sans, ...) without
// having to enumerate and keep them in sync with the app's actual fonts.
// `then` stays undefined: Vitest awaits the factory's result, and a module
// that answers `then` looks like a promise that never settles, which hung
// every test importing GalliosLogo (AppShell's, for one). `has` is needed
// too, because Vitest checks that each named import exists on the mock.
vi.mock('next/font/google', () => {
  const stubFontLoader = () => ({ className: 'mock-font', variable: '--mock-font', style: {} });
  const isStubbedExport = (key: string | symbol) => typeof key === 'string' && key !== 'then';
  return new Proxy(
    {},
    {
      get: (_target, key) => (isStubbedExport(key) ? stubFontLoader : undefined),
      has: (_target, key) => isStubbedExport(key),
    },
  );
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
