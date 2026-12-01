// apps/gallio-web/components/CopyButton.tsx
'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Small icon button that copies `value` to the clipboard (trace ids, hashes). */
export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable (insecure context) - nothing to do */
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      className="inline-flex h-5 w-5 items-center justify-center rounded text-muted transition-colors hover:text-foreground"
    >
      {copied ? <Check size={12} className="text-status-granted" /> : <Copy size={12} />}
    </button>
  );
}
