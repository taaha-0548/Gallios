// apps/gallio-web/components/brand/GalliosLoader.tsx — the brand loading
// indicator. It plays the mark's own idea, a decision splitting: a faint G
// is traced by a bright stroke, then the crossbar forks into its two branches
// one after the other and the decision dot lands. Same geometry as the full
// GalliosMark; the timeline lives in globals.css (.gl-*). Reduced motion gets
// the static mark.
export function GalliosLoader({
  size = 56,
  label = 'Loading',
  className = 'text-accent',
}: {
  size?: number;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role="status"
      aria-label={label}
    >
      <g opacity={0.18}>
        <path d="M47.56 16.44 A22 22 0 1 0 54 32" />
        <path d="M54 32 H44 L34 23 M44 32 L31 43" />
        <circle cx={31} cy={43} r={4.5} fill="currentColor" stroke="none" />
      </g>
      <path className="gl-arc" pathLength={100} d="M47.56 16.44 A22 22 0 1 0 54 32" />
      <path className="gl-branch-a" pathLength={100} d="M54 32 H44 L34 23" />
      <path className="gl-branch-b" pathLength={100} d="M44 32 L31 43" />
      <circle className="gl-dot" cx={31} cy={43} r={4.5} fill="currentColor" stroke="none" />
    </svg>
  );
}
