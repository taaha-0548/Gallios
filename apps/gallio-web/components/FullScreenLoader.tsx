// apps/gallio-web/components/FullScreenLoader.tsx — whole-viewport loading
// state with the brand loader, for moments with no app shell yet: after
// signing in, while signing out, and while the sign-in page itself loads.
import { GalliosLoader } from '@/components/brand/GalliosLoader';

/** Long enough for one full pass of the loader's animation to be seen. */
export const LOADER_MIN_MS = 2200;

export function FullScreenLoader({ label }: { label?: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-canvas">
      <GalliosLoader size={120} label={label ?? 'Loading'} />
      {label && <p className="text-body text-text-secondary">{label}</p>}
    </div>
  );
}
