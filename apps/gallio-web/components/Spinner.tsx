// apps/gallio-web/components/Spinner.tsx
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SpinnerProps {
  size?: number;
  className?: string;
}

// Reuses the RefreshCw + animate-spin treatment already established by
// ScoringPlayground's pipeline steps and "Run underwriting engine" button,
// so every loading state in the app reads as the same visual language.
export function Spinner({ size = 14, className }: SpinnerProps) {
  return <RefreshCw size={size} className={cn('animate-spin', className)} aria-hidden="true" />;
}
