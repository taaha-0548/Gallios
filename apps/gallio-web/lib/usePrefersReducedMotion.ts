// apps/gallio-web/lib/usePrefersReducedMotion.ts
//
// globals.css's `prefers-reduced-motion` block (Phase 1) catches every CSS
// transition/animation in the app for free, but it can't reach React Flow's
// JS-driven, duration-based pan/zoom (fitView/zoomIn/zoomOut take a
// `{ duration }` option, not a CSS transition) — brief §3.3 "Respect
// prefers-reduced-motion." This hook is what FlowCanvas uses to zero those
// durations out instead.
import { useEffect, useState } from 'react';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const listener = (e: MediaQueryListEvent) => setReduced(e.matches);
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);

  return reduced;
}
