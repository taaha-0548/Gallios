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
