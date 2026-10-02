// apps/gallio-web/components/SourceChip.tsx — the small grey tag naming where
// a figure or rule comes from ("HBL ••4417", "DataCheck", "SBP").
import { cn } from '@/lib/utils';

export function SourceChip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center whitespace-nowrap rounded-chip bg-surface-muted px-1.5 text-caption text-text-secondary',
        className,
      )}
    >
      {children}
    </span>
  );
}
