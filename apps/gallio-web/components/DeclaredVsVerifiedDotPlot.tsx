// apps/gallio-web/components/DeclaredVsVerifiedDotPlot.tsx — brief §6.2 #5,
// used inline per numeric row in VerificationTable. Hollow grey dot =
// declared, solid indigo dot = verified, connecting line coloured by how far
// apart they are. Each row has its own scale (these are absolute figures
// being compared to each other within one item, not across items).
import { cn } from '@/lib/utils';

function toneFor(declared: number, verified: number, undisclosed: boolean): { color: string; className: string } {
  if (undisclosed) return { color: 'var(--danger)', className: 'text-danger' };
  const diff = declared === 0 ? (verified === 0 ? 0 : 1) : Math.abs(verified - declared) / declared;
  if (diff <= 0.1) return { color: 'var(--success)', className: 'text-success' };
  if (diff <= 0.25) return { color: 'var(--warning)', className: 'text-warning' };
  return { color: 'var(--danger)', className: 'text-danger' };
}

export function DeclaredVsVerifiedDotPlot({
  declared,
  verified,
  undisclosed = false,
}: {
  declared: number;
  verified: number;
  undisclosed?: boolean;
}) {
  const max = Math.max(declared, verified, 1) * 1.15;
  const declaredPct = (declared / max) * 100;
  const verifiedPct = (verified / max) * 100;
  const { color, className } = toneFor(declared, verified, undisclosed);
  const left = Math.min(declaredPct, verifiedPct);
  const width = Math.abs(verifiedPct - declaredPct);

  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-right font-mono text-caption tabular-nums text-text-tertiary">
        {declared.toLocaleString()}
      </span>
      <div className="relative h-4 flex-1">
        <div className="absolute top-1/2 h-px w-full -translate-y-1/2 bg-border" />
        <div className="absolute top-1/2 h-0.5 -translate-y-1/2" style={{ left: `${left}%`, width: `${width}%`, backgroundColor: color }} />
        <span
          className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-text-tertiary bg-surface"
          style={{ left: `${declaredPct}%` }}
          title="Declared"
        />
        <span
          className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent"
          style={{ left: `${verifiedPct}%` }}
          title="Verified"
        />
      </div>
      <span className={cn('w-24 shrink-0 font-mono text-caption tabular-nums', className)}>{verified.toLocaleString()}</span>
    </div>
  );
}
