// apps/gallio-web/components/FullScreenLoader.tsx — whole-viewport loading
// state with the brand loader, for moments with no app shell yet: after
// signing in, while signing out, and while the sign-in page itself loads.
import { GalliosLoader } from '@/components/brand/GalliosLoader';

export function FullScreenLoader({ label }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas">
      <GalliosLoader size={64} label={label ?? 'Loading'} />
      {label && <p className="text-body text-text-secondary">{label}</p>}
    </div>
  );
}
