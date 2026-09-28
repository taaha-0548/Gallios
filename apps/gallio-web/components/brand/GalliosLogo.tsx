// apps/gallio-web/components/brand/GalliosLogo.tsx — the mark + "gallios"
// wordmark lockup. The mark stays aria-hidden (GalliosMark's default) so the
// visible "gallios" text is the only thing an accessible name is built
// from; when this is a link, aria-label="Gallios" on the anchor overrides
// that to a single clean announcement rather than letting the link's
// descendant content be read out separately (brief: "announce once, not
// twice").
import Link from 'next/link';
import { GalliosMark } from './GalliosMark';
import { instrumentSans } from '@/lib/fonts';
import { cn } from '@/lib/utils';

const SIZE_MAP = {
  sm: { mark: 28, text: 20 },
  md: { mark: 36, text: 24 },
  lg: { mark: 44, text: 30 },
} as const;

export function GalliosLogo({
  layout = 'horizontal',
  size = 'md',
  href,
  className,
}: {
  layout?: 'horizontal' | 'stacked';
  size?: 'sm' | 'md' | 'lg';
  href?: string;
  className?: string;
}) {
  const { mark, text } = SIZE_MAP[size];
  const gap = layout === 'horizontal' ? mark * 0.35 : mark * 0.15;

  const content = (
    <span
      className={cn(
        'inline-flex',
        layout === 'horizontal' ? 'flex-row items-center' : 'flex-col items-center',
        className,
      )}
      style={{ gap }}
    >
      <GalliosMark size={mark} className="shrink-0 text-accent" />
      <span
        className={cn(instrumentSans.className, 'font-semibold text-text')}
        style={{ fontSize: text, letterSpacing: '-0.03em', lineHeight: 1 }}
      >
        gallios
      </span>
    </span>
  );

  if (href) {
    return (
      <Link href={href} aria-label="Gallios" className="inline-flex">
        {content}
      </Link>
    );
  }

  return content;
}
