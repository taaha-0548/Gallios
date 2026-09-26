// apps/gallio-web/components/intake/fields.tsx — shared field primitives for
// the intake flow, each with an Urdu sub-label under it (brief §7.5: "Every
// field label shows the Urdu label beneath it... wrap in <span lang="ur"
// dir="rtl">"). Validates on blur, not on every keystroke (brief) — each
// field only reports its value up; the parent step decides when to
// validate (see app/new/page.tsx's onBlur-triggered validateStep call).
'use client';

export function UrduLabel({ text }: { text: string }) {
  return (
    <span lang="ur" dir="rtl" className="block font-urdu text-caption leading-[1.9] text-text-tertiary">
      {text}
    </span>
  );
}

export function FieldWrapper({
  label,
  urdu,
  error,
  children,
}: {
  label: string;
  urdu?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-body-strong font-medium text-text">{label}</label>
      {children}
      {urdu && <UrduLabel text={urdu} />}
      {error && <p className="text-caption text-danger">{error}</p>}
    </div>
  );
}

const inputClass =
  'h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-text placeholder:text-text-tertiary focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30';
const errorInputClass = 'border-danger focus:border-danger';

export function TextField({
  label,
  urdu,
  value,
  onChange,
  onBlur,
  error,
  placeholder,
  type = 'text',
}: {
  label: string;
  urdu?: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error?: string;
  placeholder?: string;
  type?: string;
}) {
  return (
    <FieldWrapper label={label} urdu={urdu} error={error}>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        className={`${inputClass} ${error ? errorInputClass : ''}`}
      />
    </FieldWrapper>
  );
}

export function NumberField({
  label,
  urdu,
  value,
  onChange,
  onBlur,
  error,
  prefix = 'Rs',
}: {
  label: string;
  urdu?: string;
  value: number;
  onChange: (v: number) => void;
  onBlur?: () => void;
  error?: string;
  prefix?: string;
}) {
  return (
    <FieldWrapper label={label} urdu={urdu} error={error}>
      {/* focus-within, not focus: the div itself is never focused, only the
          input inside it is — focus: here would silently never trigger. */}
      <div
        className={`flex h-10 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 ${error ? errorInputClass : ''}`}
      >
        {prefix && <span className="shrink-0 text-caption text-text-tertiary">{prefix}</span>}
        <input
          type="number"
          value={value || ''}
          onChange={(e) => onChange(Number(e.target.value) || 0)}
          onBlur={onBlur}
          className="w-full min-w-0 bg-transparent font-mono text-body text-text focus:outline-none"
        />
      </div>
    </FieldWrapper>
  );
}

export function SelectField({
  label,
  urdu,
  value,
  onChange,
  options,
}: {
  label: string;
  urdu?: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <FieldWrapper label={label} urdu={urdu}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldWrapper>
  );
}

export function SegmentedControl<T extends string | number>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean; disabledReason?: string }[];
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          title={o.disabled ? o.disabledReason : undefined}
          onClick={() => onChange(o.value)}
          className={`rounded-md border px-3 py-1.5 text-body font-medium transition-colors ${
            value === o.value
              ? 'border-accent bg-accent-subtle text-accent-text'
              : o.disabled
                ? 'cursor-not-allowed border-border text-text-tertiary opacity-50'
                : 'border-border text-text-secondary hover:text-text'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
