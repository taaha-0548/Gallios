// apps/gallio-web/components/FullBleedLoading.tsx — fills the Next.js App
// Router `loading.tsx` Suspense boundary for full-width bespoke-layout pages
// (the decision-flow canvas, the case workspace) where their real header/
// toolbar shape is too custom to fake convincingly with a skeleton — a
// plain centered brand loader is the honest signal here, not a guessed layout.
import { GalliosLoader } from '@/components/brand/GalliosLoader';

export function FullBleedLoading() {
  return (
    <div className="flex h-full min-h-[400px] w-full flex-1 items-center justify-center">
      <GalliosLoader size={88} />
    </div>
  );
}
