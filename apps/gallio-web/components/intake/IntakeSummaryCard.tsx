// apps/gallio-web/components/intake/IntakeSummaryCard.tsx — brief §7.5:
// "right 'Summary' card (sticky) showing amount, tenure, estimated
// instalment and completeness."
import { Panel } from '@/components/Surface';
import { productInfo } from '@/lib/intake/products';
import type { IntakeFormState } from '@/lib/intake/types';

export function IntakeSummaryCard({ form, completenessPct }: { form: IntakeFormState; completenessPct: number }) {
  const estimatedInstalment = form.tenureMonths > 0 ? Math.round(form.requestedAmountPKR / form.tenureMonths) : 0;

  return (
    <Panel className="flex w-full shrink-0 flex-col gap-3 p-4 lg:sticky lg:top-4 lg:w-72">
      <h3 className="text-title-sm font-semibold text-text">Summary</h3>
      <div className="flex flex-col gap-2 text-body">
        <div className="flex justify-between">
          <span className="text-text-secondary">Product</span>
          <span className="text-text">{productInfo(form.useCase)?.label ?? 'Not chosen'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-text-secondary">Amount</span>
          <span className="tabular-nums text-text">Rs {form.requestedAmountPKR.toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-text-secondary">Tenure</span>
          <span className="tabular-nums text-text">{form.tenureMonths} months</span>
        </div>
        <div className="flex justify-between">
          <span className="text-text-secondary">Est. instalment</span>
          <span className="tabular-nums text-text">Rs {estimatedInstalment.toLocaleString()}/mo</span>
        </div>
      </div>
      <div className="mt-1 flex flex-col gap-1.5">
        <div className="flex justify-between text-caption text-text-tertiary">
          <span>Completeness</span>
          <span>{completenessPct}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
          <div className="h-full rounded-full bg-accent" style={{ width: `${completenessPct}%` }} />
        </div>
      </div>
    </Panel>
  );
}
