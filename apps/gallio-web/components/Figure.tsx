// apps/gallio-web/components/Figure.tsx — a plain labelled figure, lighter
// than KpiTile (which brief §5.2 reserves for Home/Reports only, max 4 per
// row). Used inside case-workspace tabs (Overview, Bureau) for summary
// numbers that aren't top-level KPIs.
export function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-caption text-text-secondary">{label}</span>
      <span className="text-title-sm font-semibold text-text">{value}</span>
    </div>
  );
}
