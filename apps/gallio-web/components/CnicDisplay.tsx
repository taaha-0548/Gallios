// apps/gallio-web/components/CnicDisplay.tsx — brief §5.1: "shows
// 42101-•••••••-1 with a 'Reveal' button that logs an audit event." CNIC
// must be masked everywhere except where an analyst explicitly reveals it
// (brief §1) — this component is the only place that ever shows the full
// value, and only after a click, never on mount.
'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export function CnicDisplay({
  masked,
  full,
  onReveal,
}: {
  masked: string;
  full: string;
  onReveal: () => void;
}) {
  const [revealed, setRevealed] = useState(false);

  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-body text-text-secondary">
      {revealed ? full : masked}
      <button
        type="button"
        onClick={() => {
          const next = !revealed;
          setRevealed(next);
          if (next) onReveal();
        }}
        className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-caption font-medium text-accent-text hover:bg-accent-subtle"
      >
        {revealed ? <EyeOff size={12} /> : <Eye size={12} />}
        {revealed ? 'Hide' : 'Reveal'}
      </button>
    </span>
  );
}
