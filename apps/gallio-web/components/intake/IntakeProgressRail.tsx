// apps/gallio-web/components/intake/IntakeProgressRail.tsx — brief §7.5:
// "left progress rail (steps with state)". A step shows an error state if
// it has validation errors (brief).
import { useState } from 'react';
import { CheckCircle2, ChevronDown, Circle, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface IntakeStep {
  step: number;
  label: string;
}

export function IntakeProgressRail({
  steps,
  currentStep,
  stepsWithErrors,
  completedSteps,
  onSelectStep,
}: {
  steps: IntakeStep[];
  currentStep: number;
  stepsWithErrors: Set<number>;
  completedSteps: Set<number>;
  onSelectStep: (step: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = steps.find((s) => s.step === currentStep);
  const list = (
    <>
      {steps.map((s) => {
        const hasError = stepsWithErrors.has(s.step);
        const done = completedSteps.has(s.step) && !hasError;
        const current = s.step === currentStep;
        return (
          <button
            key={s.step}
            onClick={() => {
              onSelectStep(s.step);
              setOpen(false);
            }}
            className={cn(
              'flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-body transition-colors',
              current ? 'bg-accent-subtle text-accent-text' : 'text-text-secondary hover:bg-surface-muted',
            )}
          >
            {hasError ? (
              <AlertTriangle size={15} className="shrink-0 text-danger" />
            ) : done ? (
              <CheckCircle2 size={15} className="shrink-0 text-success" />
            ) : (
              <Circle size={15} className="shrink-0 text-text-tertiary" />
            )}
            <span className={cn(current && 'font-medium')}>
              {s.step}. {s.label}
            </span>
          </button>
        );
      })}
    </>
  );

  return (
    <>
      {/* Phones: show where you are; the full list opens on demand. */}
      <div className="w-full lg:hidden">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2.5 text-left"
        >
          <span className="flex flex-col">
            <span className="text-caption text-text-tertiary">
              Step {currentStep} of {steps.length}
            </span>
            <span className="text-body-strong font-medium text-text">{current?.label}</span>
          </span>
          <ChevronDown size={16} className={cn('shrink-0 text-text-tertiary transition-transform', open && 'rotate-180')} />
        </button>
        {open && <nav className="mt-1 flex flex-col gap-0.5 rounded-md border border-border bg-surface p-1">{list}</nav>}
      </div>
      <nav className="hidden w-56 shrink-0 flex-col gap-0.5 lg:flex">{list}</nav>
    </>
  );
}
