// apps/gallio-web/components/case/ExplanationBlock.tsx — brief §7.4 #8:
// EN/UR toggle, marked "Generated from the reasons above", template fallback
// when generation failed (never a raw error).
'use client';

import { useState } from 'react';
import { Panel } from '@/components/Surface';
import type { ExplanationBlock as ExplanationBlockType } from '@/lib/types/case';

export function ExplanationBlock({ explanation }: { explanation: ExplanationBlockType }) {
  const [lang, setLang] = useState<'en' | 'ur'>('en');
  const hasUrdu = explanation.ur.trim().length > 0;

  return (
    <Panel className="p-5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-title-sm font-semibold text-text">
          {explanation.source === 'generated' ? 'Explanation' : 'Standard summary'}
        </h3>
        {hasUrdu && (
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
            {(['en', 'ur'] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={`rounded px-2 py-1 text-caption font-medium ${lang === l ? 'bg-accent-subtle text-accent-text' : 'text-text-tertiary'}`}
              >
                {l === 'en' ? 'English' : 'اردو'}
              </button>
            ))}
          </div>
        )}
      </div>
      {explanation.source === 'generated' ? (
        <p className="mb-2 text-caption text-text-tertiary">Generated from the reasons above.</p>
      ) : (
        <p className="mb-2 text-caption text-warning">Written summary unavailable; showing standard summary.</p>
      )}
      {lang === 'en' ? (
        <p className="max-w-2xl text-body leading-relaxed text-text">{explanation.en}</p>
      ) : (
        <p lang="ur" dir="rtl" className="max-w-2xl font-urdu text-body leading-[1.9] text-text">
          {explanation.ur}
        </p>
      )}
    </Panel>
  );
}
