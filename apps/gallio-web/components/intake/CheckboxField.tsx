// apps/gallio-web/components/intake/CheckboxField.tsx — a simple labelled
// checkbox for the intake flow (declarations, "same as current address", etc).
export function CheckboxField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-body text-text">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 rounded-sm border-border-strong accent-accent" />
      {label}
    </label>
  );
}
