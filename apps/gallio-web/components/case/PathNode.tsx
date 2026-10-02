// apps/gallio-web/components/case/PathNode.tsx — one step in the decision
// path: category tile, step type, title, a one-line result, and a status mark
// in the corner. Reuses the policy-flow canvas's category tile colours, so a
// "Split" step looks the same here and on /flow.
import { Calculator, CheckCircle2, ChartLine, Database } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Spinner } from '@/components/Spinner';
import { SplitIcon } from '@/components/icons/SplitIcon';
import { StatusMark, type StatusMarkShape, type StatusMarkTone } from '@/components/StatusMark';
import type { FlowNodeStatus } from '@/lib/flow/types';
import type { DecisionPathNode } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const TILE: Record<string, { tint: string; ink: string; icon: LucideIcon | 'split' }> = {
  data: { tint: 'bg-category-data-tint', ink: 'text-category-data-ink', icon: Database },
  check: { tint: 'bg-category-check-tint', ink: 'text-category-check-ink', icon: CheckCircle2 },
  split: { tint: 'bg-category-split-tint', ink: 'text-category-split-ink', icon: 'split' },
  calc: { tint: 'bg-category-calc-tint', ink: 'text-category-calc-ink', icon: Calculator },
  model: { tint: 'bg-category-model-tint', ink: 'text-category-model-ink', icon: ChartLine },
  manual: { tint: 'bg-category-manual-tint', ink: 'text-category-manual-ink', icon: CheckCircle2 },
  outcome: { tint: 'bg-category-manual-tint', ink: 'text-category-manual-ink', icon: CheckCircle2 },
};

const STATUS_TEXT: Record<FlowNodeStatus, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
  neutral: 'text-text-tertiary',
  running: 'text-info',
};

const STATUS_TONE: Record<FlowNodeStatus, StatusMarkTone> = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  neutral: 'neutral',
  running: 'info',
};

// Shape as well as colour (brief section 3.4), so a step's state survives
// greyscale: passed is solid, needs attention is half, failed is a ring, and a
// step that never ran is dashed.
const STATUS_SHAPE: Record<FlowNodeStatus, StatusMarkShape> = {
  success: 'solid',
  warning: 'half',
  danger: 'ring',
  info: 'ring',
  neutral: 'dashed-ring',
  running: 'half',
};

export function PathNode({
  node,
  skipped = false,
  runState,
  onSelect,
}: {
  node: DecisionPathNode;
  /** The run stopped before this step: it renders greyed with a dashed ring instead of a status. */
  skipped?: boolean;
  /** While a live scoring run is in flight: the step being worked on, or one still waiting its turn. */
  runState?: 'active' | 'waiting';
  onSelect?: () => void;
}) {
  const tile = TILE[node.category] ?? TILE.manual;
  const Icon = tile.icon;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'relative flex w-node min-w-36 shrink items-start gap-2.5 rounded-lg border border-border bg-surface p-2.5 text-left shadow-node transition-colors hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        skipped && 'opacity-50',
        runState === 'active' && 'border-accent ring-2 ring-accent/30',
        runState === 'waiting' && 'opacity-50',
      )}
    >
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', tile.tint)}>
        {Icon === 'split' ? (
          <SplitIcon size={16} className={tile.ink} />
        ) : (
          <Icon size={16} strokeWidth={1.75} className={tile.ink} />
        )}
      </span>
      <span className="flex min-w-0 flex-col pr-3">
        <span className="text-caption text-text-tertiary">{node.label}</span>
        <span className="text-body-strong font-medium text-text">{node.title}</span>
        <span className={cn('text-caption', skipped ? 'text-text-tertiary' : STATUS_TEXT[node.status])}>{node.resultLine}</span>
      </span>
      <span className="absolute right-2.5 top-2.5">
        {runState === 'active' ? (
          <Spinner size={10} />
        ) : (
          <StatusMark tone={STATUS_TONE[node.status]} shape={skipped ? 'dashed-ring' : STATUS_SHAPE[node.status]} size={8} />
        )}
      </span>
    </button>
  );
}
