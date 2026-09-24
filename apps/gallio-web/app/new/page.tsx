// apps/gallio-web/app/new/page.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Zap, Car, Home, Briefcase, ArrowRight, IdCard, ListChecks, ShieldCheck, Gauge } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Panel, Group } from '@/components/Surface';
import { USE_CASE_REQUIREMENTS, DOMAIN_CONFIGS } from '@/lib/registry';

const USE_CASE_ICON: Record<string, React.ElementType> = {
  bnpl: Zap,
  car_loan: Car,
  home_loan: Home,
  sme_lending: Briefcase,
};

const HOW_IT_WORKS = [
  { icon: IdCard, title: 'Customer identity', body: 'Enter the CNIC or business registration number to open the case.' },
  { icon: ListChecks, title: 'Product selection', body: 'Pick the underwriting product — each one requires a fixed set of data domains.' },
  { icon: ShieldCheck, title: 'Banking consent', body: 'If the product needs banking data, the customer authorizes access via OTP before scoring can run.' },
  { icon: Gauge, title: 'Risk scoring', body: 'Once every required connection is granted, run the engine to generate a risk decision.' },
];

export default function NewCasePage() {
  const router = useRouter();
  const [customerId, setCustomerId] = useState('');
  const [useCase, setUseCase] = useState('car_loan');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!customerId.trim()) return;
    router.push(`/applications/${encodeURIComponent(customerId.trim())}?useCase=${useCase}`);
  }

  const selected = USE_CASE_REQUIREMENTS[useCase];

  return (
    <div className="flex flex-col gap-5">
      <header className="border-b border-border pb-3.5">
        <h1 className="text-display-sm font-semibold">Start a new case</h1>
        <p className="mt-0.5 text-micro text-muted">Enter the customer identity and pick a product</p>
      </header>

      <div className="flex flex-wrap items-start gap-6">
      <Panel asChild>
      <form onSubmit={handleSubmit} className="flex w-full max-w-lg flex-col gap-5 p-6">
        <div>
          <label className="mb-1.5 block text-[11.5px] font-medium text-muted" htmlFor="customerId">
            Customer ID / CNIC
          </label>
          <input
            id="customerId"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            placeholder="42101-1234567-1"
            className="w-full rounded-sm border border-border bg-background px-3 py-2.5 font-mono text-[13px] text-foreground placeholder:text-muted focus:border-accent focus:outline-none"
            required
          />
        </div>

        <div>
          <label className="mb-1.5 block text-[11.5px] font-medium text-muted">Underwriting product</label>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(USE_CASE_REQUIREMENTS).map(([id, config]) => {
              const Icon = USE_CASE_ICON[id];
              const active = useCase === id;
              return (
                <button
                  type="button"
                  key={id}
                  onClick={() => setUseCase(id)}
                  className={`flex items-center gap-2 rounded-sm border px-3 py-2.5 text-left text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'border-accent bg-accent/10 text-accent'
                      : 'border-border text-muted hover:text-foreground'
                  }`}
                >
                  <Icon size={15} />
                  {config.title}
                </button>
              );
            })}
          </div>
        </div>

        {selected && (
          <Group className="border-t border-border pt-4">
            <p className="text-[11.5px] text-muted">{selected.subtitle}</p>
            <div className="flex flex-wrap gap-1.5">
              {selected.domains.map((domain) => (
                <span
                  key={domain}
                  className="rounded bg-white/5 px-2 py-0.5 text-[10.5px] font-medium text-foreground/80"
                >
                  {DOMAIN_CONFIGS[domain]?.name ?? domain}
                </span>
              ))}
            </div>
          </Group>
        )}

        <Button type="submit" className="justify-center">
          Start case
          <ArrowRight size={15} />
        </Button>
      </form>
      </Panel>

      <Panel className="min-w-[260px] max-w-sm flex-1 p-6">
        <h2 className="mb-4 text-[11px] font-medium uppercase tracking-wide text-muted">How this works</h2>
        <ul className="flex flex-col gap-4">
          {HOW_IT_WORKS.map((step, idx) => {
            const Icon = step.icon;
            return (
              <li key={step.title} className="flex gap-3">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-accent/10 text-accent">
                  <Icon size={14} />
                </div>
                <div>
                  <div className="text-[12.5px] font-medium text-foreground">
                    {idx + 1}. {step.title}
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{step.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
      </div>
    </div>
  );
}
