// apps/gallio-web/components/case/FairnessNote.tsx — brief §7.4 #9.
import { Info } from 'lucide-react';
import { Callout } from '@/components/Callout';

export function FairnessNote({ excludedAttributes }: { excludedAttributes: string[] }) {
  return (
    <Callout
      tone="info"
      icon={Info}
      title="Not used in this decision"
      description={`${excludedAttributes.join(', ')}.`}
    />
  );
}
