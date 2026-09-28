// apps/gallio-web/components/RouteLoading.tsx — fills the Next.js App
// Router `loading.tsx` Suspense boundary for list-style pages (the ones
// built on PageContainer/PageHeader). Reuses the exact skeleton-block
// convention DataTable's own isLoading rows already use (animate-pulse +
// bg-surface-muted) rather than inventing a second loading language.
import { PageContainer, PageHeader } from '@/components/PageHeader';

export function RouteLoading({ title }: { title: string }) {
  return (
    <PageContainer>
      <PageHeader title={title} />
      <div className="flex flex-col gap-3">
        <div className="h-9 w-full max-w-sm animate-pulse rounded-md bg-surface-muted" />
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex h-11 items-center gap-4 border-b border-border px-3 last:border-b-0">
              <div className="h-4 w-full max-w-[160px] animate-pulse rounded bg-surface-muted" />
              <div className="h-4 w-full max-w-[100px] animate-pulse rounded bg-surface-muted" />
              <div className="h-4 w-full max-w-[80px] animate-pulse rounded bg-surface-muted" />
            </div>
          ))}
        </div>
      </div>
    </PageContainer>
  );
}
