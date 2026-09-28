// apps/gallio-web/components/icons/SplitIcon.tsx — the fork-only glyph
// derived from the Gallios mark (crossbar + two unequal branches, no arc),
// for Split nodes on the decision-flow canvas. Never use the full
// GalliosMark inside a node — this is the node-scale variant of the same
// visual idea.
export function SplitIcon({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M52 32 H40 L28 21 M40 32 L25 45" />
    </svg>
  );
}
