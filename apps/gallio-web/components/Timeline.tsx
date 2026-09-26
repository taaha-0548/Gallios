// apps/gallio-web/components/Timeline.tsx — brief §5.2: vertical list, 12px
// node, connecting 1px line, timestamp right-aligned, actor, action.
import { format } from 'date-fns';
import type { AuditEvent } from '@/lib/types/case';
import { getAuditEventLabel } from '@/lib/labels';

export function Timeline({ events }: { events: AuditEvent[] }) {
  return (
    <ol className="flex flex-col">
      {events.map((event, i) => (
        <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
          {i < events.length - 1 && <span className="absolute left-[5px] top-3 h-full w-px bg-border" />}
          <span className="relative mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-accent bg-surface" />
          <div className="flex flex-1 items-start justify-between gap-3">
            <div>
              <div className="text-body text-text">
                <span className="font-medium">{event.actor}</span> — {getAuditEventLabel(event.type)}
              </div>
              <div className="mt-0.5 text-caption text-text-tertiary">{event.detail}</div>
              {event.inputHash && (
                <div className="mt-1 inline-block rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-caption text-accent-text">
                  {event.inputHash}
                </div>
              )}
            </div>
            <span className="shrink-0 text-caption text-text-tertiary" title={event.at}>
              {format(new Date(event.at), 'd MMM, HH:mm')}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
