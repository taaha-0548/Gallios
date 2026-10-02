// apps/gallio-web/components/StatusMark.tsx — brief §3.4: a status dot whose
// SHAPE carries meaning independently of colour, so status reads correctly
// in greyscale (colour-blind users, printed audit exports). Four shapes:
// solid (definite/pass/fail), half (partial/in progress), ring (neutral/
// informational), dashed-ring (not applicable/not used). This screen's
// mockup only exercises solid and dashed-ring, but all four are built per
// the brief's own spec and shown in the dev gallery.
import { cn } from '@/lib/utils';

export type StatusMarkShape = 'solid' | 'half' | 'ring' | 'dashed-ring';
export type StatusMarkTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_VAR: Record<StatusMarkTone, string> = {
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  info: 'var(--info)',
  neutral: 'var(--neutral)',
};

export function StatusMark({
  tone,
  shape = 'solid',
  size = 8,
  className,
}: {
  tone: StatusMarkTone;
  shape?: StatusMarkShape;
  size?: number;
  className?: string;
}) {
  const color = TONE_VAR[tone];
  const strokeWidth = 1.5;
  const r = size / 2 - strokeWidth / 2;
  const c = size / 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('shrink-0', className)}
      data-shape={shape}
      aria-hidden="true"
    >
      {shape === 'solid' && <circle cx={c} cy={c} r={c} fill={color} />}
      {shape === 'ring' && <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={strokeWidth} />}
      {shape === 'dashed-ring' && (
        <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={strokeWidth} strokeDasharray="2 1.5" />
      )}
      {shape === 'half' && (
        <>
          <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={strokeWidth} />
          <path d={`M ${c} ${strokeWidth / 2} A ${r} ${r} 0 0 1 ${c} ${size - strokeWidth / 2} Z`} fill={color} />
        </>
      )}
    </svg>
  );
}
