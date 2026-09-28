// apps/gallio-web/components/FullBleedLoading.tsx — fills the Next.js App
// Router `loading.tsx` Suspense boundary for full-width bespoke-layout pages
// (the decision-flow canvas, the case workspace) where their real header/
// toolbar shape is too custom to fake convincingly with a skeleton — a
// plain centered spinner is the honest signal here, not a guessed layout.
import { Spinner } from '@/components/Spinner';

export function FullBleedLoading() {
  return (
    <div className="flex h-full min-h-[400px] w-full flex-1 items-center justify-center">
      <Spinner size={20} className="text-text-tertiary" />
    </div>
  );
}
