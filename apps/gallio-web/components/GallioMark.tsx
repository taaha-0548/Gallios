// apps/gallio-web/components/GallioMark.tsx
// A small custom geometric mark for the three brand-critical spots (sidebar,
// login, RiskDashboard empty state) — deliberately distinct from the generic
// lucide-react set used everywhere else. A notched badge (cut top-right
// corner) with an inner checkmark stroke: "verified" without borrowing
// lucide's ShieldCheck silhouette.
export function GallioMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 3H15L21 9V21H3V3Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M8 12.5L10.5 15L17 9" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
