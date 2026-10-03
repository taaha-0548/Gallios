// apps/gallio-web/components/brand/ProductTour.tsx — a tour of the real portal (opening a case, running the scoring,
// recording a decision), cut from the portal itself. It starts muted and looping, because browsers do not allow
// autoplay with sound; two buttons (shown on hover) let the viewer pause it and turn the sound on. With reduced motion it does not
// start by itself.
'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { cn } from '@/lib/utils';

const BUTTON =
  'flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface/95 text-text shadow-float transition-colors hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export function ProductTour({ className }: { className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    // Reduced motion: stay on the first frame until the viewer presses play.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) ref.current?.pause();
  }, []);

  function togglePlay() {
    const v = ref.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  }

  function toggleMuted() {
    const v = ref.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }

  return (
    <div className={cn('group relative overflow-hidden', className)}>
      <video
        ref={ref}
        className="h-full w-full object-cover"
        src="/promo/gallios-tour.mp4"
        poster="/promo/gallios-tour-poster.jpg"
        aria-label="A tour of the Gallios workspace: opening a case, running the scoring, and recording a decision"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      {/* Shown on hover and on keyboard focus, always while paused, and always on touch screens (no hover there). */}
      <div
        className={cn(
          'absolute bottom-3 right-3 flex gap-1.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100',
          !playing && 'opacity-100',
        )}
      >
        <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause the tour' : 'Play the tour'} className={BUTTON}>
          {playing ? <Pause size={16} strokeWidth={1.75} /> : <Play size={16} strokeWidth={1.75} />}
        </button>
        <button type="button" onClick={toggleMuted} aria-label={muted ? 'Turn the sound on' : 'Turn the sound off'} aria-pressed={!muted} className={BUTTON}>
          {muted ? <VolumeX size={16} strokeWidth={1.75} /> : <Volume2 size={16} strokeWidth={1.75} />}
        </button>
      </div>
    </div>
  );
}
