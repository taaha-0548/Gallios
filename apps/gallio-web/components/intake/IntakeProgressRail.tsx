// apps/gallio-web/components/intake/IntakeProgressRail.tsx — brief §7.5:
// "left progress rail (steps with state)". A step shows an error state if
// it has validation errors (brief).
import { CheckCircle2, Circle, AlertTriangle } from 'lucide-react';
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
  return (
    <nav className="flex w-full shrink-0 flex-col gap-0.5 lg:w-56">
      {steps.map((s) => {
        const hasError = stepsWithErrors.has(s.step);
        const done = completedSteps.has(s.step) && !hasError;
        const current = s.step === currentStep;
        return (
          <button
            key={s.step}
            onClick={() => onSelectStep(s.step)}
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
    </nav>
  );
}
