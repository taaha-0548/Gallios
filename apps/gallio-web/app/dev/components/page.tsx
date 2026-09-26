// apps/gallio-web/app/dev/components/page.tsx
// Component gallery for reviewing the redesign's foundation (brief Phase 1:
// "/dev/components gallery ... so the analyst can review them"). Returns 404
// outside development — Next.js has no route-level "dev only" flag, so this
// is the standard way to keep a route out of what a production build serves.
import { notFound } from 'next/navigation';
import { Building2, CheckCircle2, Clock, UserRoundSearch, XCircle, Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Panel, Group, Row } from '@/components/Surface';
import { StatusPill } from '@/components/StatusPill';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader, PageContainer } from '@/components/PageHeader';

const COLOR_SWATCHES: { name: string; className: string }[] = [
  { name: 'canvas', className: 'bg-canvas' },
  { name: 'surface', className: 'bg-surface' },
  { name: 'surface-muted', className: 'bg-surface-muted' },
  { name: 'border', className: 'bg-border' },
  { name: 'border-strong', className: 'bg-border-strong' },
  { name: 'accent', className: 'bg-accent' },
  { name: 'accent-subtle', className: 'bg-accent-subtle' },
  { name: 'success / success-bg', className: 'bg-success-bg' },
  { name: 'warning / warning-bg', className: 'bg-warning-bg' },
  { name: 'danger / danger-bg', className: 'bg-danger-bg' },
  { name: 'info / info-bg', className: 'bg-info-bg' },
  { name: 'neutral / neutral-bg', className: 'bg-neutral-bg' },
];

const CATEGORY_TILES: { name: string; tint: string; ink: string; icon: typeof Building2 }[] = [
  { name: 'Data source', tint: 'bg-category-data-tint', ink: 'text-category-data-ink', icon: Building2 },
];

const TYPE_SAMPLES: { token: string; className: string; sample: string }[] = [
  { token: 'text-caption', className: 'text-caption text-text-tertiary', sample: 'Node type label, helper text, axis labels' },
  { token: 'text-body', className: 'text-body text-text', sample: 'Default body, table cells, form values' },
  { token: 'text-body-strong (+ font-medium)', className: 'text-body-strong font-medium text-text', sample: 'Node titles, labels, buttons' },
  { token: 'text-title-sm', className: 'text-title-sm font-semibold text-text', sample: 'Card and panel titles' },
  { token: 'text-title', className: 'text-title font-semibold text-text', sample: 'Page and inspector titles' },
  { token: 'text-figure', className: 'text-figure font-semibold text-text', sample: 'Rs 785,000' },
];

export default function ComponentGalleryPage() {
  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <PageContainer>
      <PageHeader title="Component gallery" subtitle="Dev-only review of the ABL redesign's foundation tokens and primitives — not shipped in production." />

      <Group title="Color tokens">
        <div className="grid grid-cols-4 gap-3">
          {COLOR_SWATCHES.map((s) => (
            <div key={s.name} className="flex flex-col gap-1.5">
              <div className={`h-12 rounded-lg border border-border ${s.className}`} />
              <span className="text-caption text-text-tertiary">{s.name}</span>
            </div>
          ))}
        </div>
      </Group>

      <Group title="Category tiles">
        <div className="flex gap-3">
          {CATEGORY_TILES.map(({ name, tint, ink, icon: Icon }) => (
            <div key={name} className="flex flex-col items-center gap-1.5">
              <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${tint}`}>
                <Icon size={16} strokeWidth={1.75} className={ink} />
              </div>
              <span className="text-caption text-text-tertiary">{name}</span>
            </div>
          ))}
        </div>
        <p className="text-caption text-text-tertiary">
          The remaining five tiles (calculation, split, model, verification, manual review) follow the same pattern
          — see tailwind.config.ts `category.*` and globals.css `--category-*-tint`/`-ink`.
        </p>
      </Group>

      <Group title="Type scale">
        <div className="flex flex-col gap-3">
          {TYPE_SAMPLES.map((t) => (
            <Row key={t.token}>
              <span className={t.className}>{t.sample}</span>
              <span className="font-mono text-caption text-accent-text">{t.token}</span>
            </Row>
          ))}
        </div>
      </Group>

      <Group title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Danger</Button>
          <Button disabled>Disabled</Button>
        </div>
      </Group>

      <Group title="Badges">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="destructive">Destructive</Badge>
        </div>
      </Group>

      <Group title="Status pills">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone="granted" label="Approved" />
          <StatusPill tone="pending" label="Refer to analyst" />
          <StatusPill tone="denied" label="Declined" />
          <StatusPill tone="expired" label="Not applicable" />
          <StatusPill tone="revoked" label="Pending" />
        </div>
      </Group>

      <Group title="Decision badges (target mapping — DecisionBadge not yet built, Phase 4)">
        <div className="flex flex-wrap items-center gap-3 text-caption text-text-tertiary">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-bg px-2.5 py-1 text-caption font-medium text-success">
            <CheckCircle2 size={12} /> Approve
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning-bg px-2.5 py-1 text-caption font-medium text-warning">
            <UserRoundSearch size={12} /> Refer
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-danger/30 bg-danger-bg px-2.5 py-1 text-caption font-medium text-danger">
            <XCircle size={12} /> Decline
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-info-bg px-2.5 py-1 text-caption font-medium text-info">
            <Clock size={12} /> Pending
          </span>
        </div>
      </Group>

      <Group title="Panel / Group / Row">
        <Panel className="p-4">
          <Group title="Case summary">
            <Row>
              <span className="text-body text-text-secondary">Customer</span>
              <span className="text-body text-text">99928-•••••••-1</span>
            </Row>
            <Row>
              <span className="text-body text-text-secondary">Amount</span>
              <span className="text-body text-text">Rs 1,000,000</span>
            </Row>
          </Group>
        </Panel>
      </Group>

      <Group title="Empty state">
        <EmptyState
          icon={Inbox}
          title="No applications need your review"
          description="New applications assigned to you will appear here."
          action={<Button size="sm">Start a new application</Button>}
        />
      </Group>
    </PageContainer>
  );
}
