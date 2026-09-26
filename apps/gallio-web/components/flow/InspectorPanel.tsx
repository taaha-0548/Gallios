// apps/gallio-web/components/flow/InspectorPanel.tsx — brief §5.4: opens on
// node selection, 480px, header (category tile, subtitle, title), underline
// tabs Result/Inspect data/Explanation/Comments(n).
'use client';

import { X, MessageSquare } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/EmptyState';
import type { FlowNodeData } from '@/lib/flow/types';
import { cn } from '@/lib/utils';

const CATEGORY_STYLE: Record<FlowNodeData['category'], { tint: string; ink: string }> = {
  data: { tint: 'bg-category-data-tint', ink: 'text-category-data-ink' },
  calc: { tint: 'bg-category-calc-tint', ink: 'text-category-calc-ink' },
  split: { tint: 'bg-category-split-tint', ink: 'text-category-split-ink' },
  model: { tint: 'bg-category-model-tint', ink: 'text-category-model-ink' },
  check: { tint: 'bg-category-check-tint', ink: 'text-category-check-ink' },
  manual: { tint: 'bg-category-manual-tint', ink: 'text-category-manual-ink' },
  outcome: { tint: 'bg-category-manual-tint', ink: 'text-category-manual-ink' },
};

export function InspectorPanel({ data, onClose }: { data: FlowNodeData; onClose: () => void }) {
  const style = CATEGORY_STYLE[data.category];

  return (
    <aside className="flex w-[480px] shrink-0 flex-col border-l border-border bg-surface">
      <div className="flex items-start justify-between gap-3 border-b border-border p-4">
        <div className="flex items-center gap-3">
          <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', style.tint, style.ink)}>
            {data.category[0].toUpperCase()}
          </div>
          <div>
            <div className="text-caption text-text-tertiary">{data.typeLabel}</div>
            <h2 className="text-title font-semibold text-text">{data.title}</h2>
          </div>
        </div>
        <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-md text-text-tertiary hover:bg-surface-muted">
          <X size={15} />
        </button>
      </div>

      <Tabs defaultValue="result" className="flex-1 overflow-hidden">
        <TabsList className="px-4">
          <TabsTrigger value="result">Result</TabsTrigger>
          <TabsTrigger value="inspect">Inspect data</TabsTrigger>
          <TabsTrigger value="explanation">Explanation</TabsTrigger>
          <TabsTrigger value="comments">Comments (0)</TabsTrigger>
        </TabsList>

        <div className="overflow-y-auto p-4">
          <TabsContent value="result" className="flex flex-col gap-3">
            {data.result.map((f) => (
              <div key={f.label} className="flex items-center justify-between gap-3 text-body">
                <span className="text-text-secondary">{f.label}</span>
                <span className={cn('text-text', f.mono && 'rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-caption text-accent-text')}>
                  {f.value}
                </span>
              </div>
            ))}
          </TabsContent>

          <TabsContent value="inspect" className="flex flex-col gap-4">
            {data.inspectData.map((section) => (
              <details key={section.section} open className="rounded-lg border border-border">
                <summary className="cursor-pointer bg-surface-muted px-3 py-2 text-body-strong font-medium text-text">
                  {section.section}
                </summary>
                <div className="flex flex-col gap-2 p-3">
                  {section.fields.map((f) => (
                    <div key={f.label} className="flex items-center justify-between gap-3">
                      <span className="text-caption text-text-secondary">
                        {f.label}
                        {f.required && <span className="text-accent">*</span>}
                      </span>
                      <span
                        className={cn(
                          'rounded-md bg-surface-muted px-2 py-1 text-caption text-text',
                          f.mono && 'font-mono text-accent-text',
                        )}
                      >
                        {f.value}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </TabsContent>

          <TabsContent value="explanation">
            <p className="text-body leading-relaxed text-text">{data.explanation}</p>
          </TabsContent>

          <TabsContent value="comments">
            <EmptyState icon={MessageSquare} title="No comments yet" description="Comments on this step aren't available in this preview." />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
