// apps/gallio-web/components/case/DecisionPathStrip.tsx — "How this
// recommendation was reached": the steps a case ran through, joined by an
// accent line, ending in the outcome fork. Handles a run that stopped early
// (a hard policy failure): steps after the stop render greyed with a muted
// connector, and the fork attaches to the last step that actually ran.
// Horizontal from lg up; stacked vertically below it.
import { Fragment, useEffect, useState } from 'react';
import { OutcomeFork } from './OutcomeFork';
import { PathNode } from './PathNode';
import type { OutcomeTone } from '@/lib/decisionView';
import type { DecisionPathNode, RecommendationKey } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const STEP_MS = 450;

function Connector({ muted = false }: { muted?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'ml-6 h-4 w-0.5 rounded-full lg:ml-0 lg:h-0.5 lg:w-auto lg:min-w-3.5 lg:grow',
        'transition-colors duration-300',
        muted ? 'bg-border-strong' : 'bg-accent',
      )}
    />
  );
}

export function DecisionPathStrip({
  nodes,
  stoppedAtIndex,
  outcome,
  outcomeTone,
  outcomeLabel,
  running = false,
  onSelectNode,
}: {
  nodes: DecisionPathNode[];
  /** Index of the last step that ran, when the case stopped early. Undefined: every step ran. */
  stoppedAtIndex?: number;
  outcome: RecommendationKey;
  outcomeTone?: OutcomeTone;
  outcomeLabel?: string;
  /** A live scoring run is in flight: steps light up one after another until it settles. */
  running?: boolean;
  onSelectNode?: (node: DecisionPathNode, index: number) => void;
}) {
  const lastRun = stoppedAtIndex ?? nodes.length - 1;
  const ran = nodes.slice(0, lastRun + 1);
  const skipped = nodes.slice(lastRun + 1);

  // Sweep through the steps that run, looping until the run settles.
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!running) return;
    setActive(0);
    const timer = setInterval(() => setActive((i) => (i + 1) % ran.length), STEP_MS);
    return () => clearInterval(timer);
  }, [running, ran.length]);
  const runState = (i: number) => (running ? (i === active ? 'active' : i > active ? 'waiting' : undefined) : undefined);

  return (
    <div id="decision-path" className="flex flex-col gap-3">
      <span className="text-section-subtitle font-medium text-text-secondary">How this recommendation was reached</span>
      <div className="flex flex-col lg:flex-row lg:items-center">
        {ran.map((node, i) => (
          <Fragment key={`${node.category}-${i}`}>
            <PathNode node={node} runState={runState(i)} onSelect={() => onSelectNode?.(node, i)} />
            <Connector muted={running && i >= active} />
          </Fragment>
        ))}
        <OutcomeFork outcome={outcome} tone={outcomeTone} label={outcomeLabel} />
        {skipped.map((node, i) => (
          <Fragment key={`skipped-${node.category}-${i}`}>
            <Connector muted />
            <PathNode node={node} skipped onSelect={() => onSelectNode?.(node, lastRun + 1 + i)} />
          </Fragment>
        ))}
      </div>
    </div>
  );
}
