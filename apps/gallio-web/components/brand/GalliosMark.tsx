// apps/gallio-web/components/brand/GalliosMark.tsx — the Gallios brand mark
// ("Decision split"): a single-stroke G whose crossbar forks into two
// unequal branches, echoing a split node on the decision-flow canvas. Three
// geometry variants exist because the fork closes up illegibly if the full
// drawing is just scaled down — each is hand-tuned for its size range, not
// a single path stretched (see the brief this was built from). Geometry is
// exact; do not "simplify" or redraw it.
import type { ReactNode } from 'react';

type Variant = 'auto' | 'full' | 'medium' | 'small';

function resolveVariant(variant: Variant, size: number): 'full' | 'medium' | 'small' {
  if (variant !== 'auto') return variant;
  if (size >= 48) return 'full';
  if (size >= 24) return 'medium';
  return 'small';
}

export function GalliosMark({
  size = 24,
  variant = 'auto',
  className = 'text-accent',
  title,
}: {
  size?: number;
  variant?: Variant;
  className?: string;
  title?: string;
}) {
  const resolved = resolveVariant(variant, size);

  let content: ReactNode;
  if (resolved === 'full') {
    content = (
      <>
        <path d="M47.56 16.44 A22 22 0 1 0 54 32" strokeWidth={5} />
        <path d="M54 32 H44 L34 23 M44 32 L31 43" strokeWidth={5} />
        <circle cx={31} cy={43} r={4.5} fill="currentColor" stroke="none" />
      </>
    );
  } else if (resolved === 'medium') {
    content = (
      <>
        <path d="M47.56 16.44 A22 22 0 1 0 54 32" strokeWidth={6.5} />
        <path d="M54 32 H44 L34 23 M44 32 L31 43" strokeWidth={6.5} />
        {/* The dot is a little larger than the full drawing's (5.4 vs 4.5): at this stroke weight 4.5 would read as a bump on the branch, not a dot. */}
        <circle cx={31} cy={43} r={5.4} fill="currentColor" stroke="none" />
      </>
    );
  } else {
    content = (
      <>
        <path d="M47.56 16.44 A22 22 0 1 0 54 32" strokeWidth={8} />
        <path d="M54 32 H45 L37 24 M45 32 L35 42" strokeWidth={8} />
      </>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      {content}
    </svg>
  );
}
