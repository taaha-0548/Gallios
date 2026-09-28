// apps/gallio-web/components/flow/FlowNode.tsx — brief §5.4 node anatomy:
// white card, 1px border, 10px radius, 240x56, subtle shadow. Category tile
// left, type label + title right, optional result line. Status dot
// top-right. Selected = accent border + ring. Off-path = 45% opacity.
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Building2, Calculator, Cpu, ShieldCheck, User, Flag } from 'lucide-react';
import { SplitIcon } from '@/components/icons/SplitIcon';
import { cn } from '@/lib/utils';
import type { FlowNodeCategory, FlowNodeData, FlowNodeStatus } from '@/lib/flow/types';

const CATEGORY_STYLE: Record<FlowNodeCategory, { tint: string; ink: string; icon: typeof Building2 | null }> = {
  data: { tint: 'bg-category-data-tint', ink: 'text-category-data-ink', icon: Building2 },
  calc: { tint: 'bg-category-calc-tint', ink: 'text-category-calc-ink', icon: Calculator },
  // Split nodes use the brand-derived fork glyph (SplitIcon), not a generic
  // lucide icon — rendered as a special case below since its prop shape
  // (fixed stroke-width 6, per the brand brief) doesn't match lucide's.
  split: { tint: 'bg-category-split-tint', ink: 'text-category-split-ink', icon: null },
  model: { tint: 'bg-category-model-tint', ink: 'text-category-model-ink', icon: Cpu },
  check: { tint: 'bg-category-check-tint', ink: 'text-category-check-ink', icon: ShieldCheck },
  manual: { tint: 'bg-category-manual-tint', ink: 'text-category-manual-ink', icon: User },
  outcome: { tint: 'bg-category-manual-tint', ink: 'text-category-manual-ink', icon: Flag },
};

const STATUS_DOT: Record<FlowNodeStatus, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info animate-pulse',
  neutral: 'bg-border-strong',
  running: 'bg-info animate-pulse',
};

export function FlowNode({ data, selected }: NodeProps & { data: FlowNodeData }) {
  const style = CATEGORY_STYLE[data.category];
  const Icon = style.icon;

  return (
    <div
      className={cn(
        'relative flex h-14 w-60 items-center gap-2.5 rounded-lg border bg-surface px-2.5 shadow-node transition-opacity',
        selected ? 'border-accent ring-2 ring-accent-subtle' : 'border-border',
        !data.onPath && 'opacity-45',
      )}
    >
      <Handle type="target" position={Position.Top} className="!bg-border-strong" />
      <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', style.tint)}>
        {Icon ? <Icon size={16} strokeWidth={1.75} className={style.ink} /> : <SplitIcon size={16} className={style.ink} />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-caption text-text-tertiary">{data.typeLabel}</div>
        <div className="truncate text-body-strong font-medium text-text">{data.title}</div>
        {data.resultLine && <div className="truncate text-caption text-text-tertiary">{data.resultLine}</div>}
      </div>
      <span className={cn('absolute right-2 top-2 h-1.5 w-1.5 rounded-full', STATUS_DOT[data.status])} />
      <Handle type="source" position={Position.Bottom} className="!bg-border-strong" />
    </div>
  );
}
