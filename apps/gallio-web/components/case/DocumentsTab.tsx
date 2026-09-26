// apps/gallio-web/components/case/DocumentsTab.tsx — brief §7.4 Documents:
// required-document list, status badge, uploaded-by/time, preview in a
// Sheet, "Replaced by consented bank data" note.
'use client';

import { useState } from 'react';
import { CheckCircle2, Clock, FileX2, UploadCloud } from 'lucide-react';
import { format } from 'date-fns';
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { Row } from '@/components/Surface';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { CaseDetail, DocumentItem, DocumentStatus } from '@/lib/types/case';

const STATUS_META: Record<DocumentStatus, { tone: BadgeTone; icon: typeof CheckCircle2; label: string }> = {
  missing: { tone: 'neutral', icon: FileX2, label: 'Missing' },
  uploaded: { tone: 'info', icon: Clock, label: 'Uploaded' },
  verified: { tone: 'success', icon: CheckCircle2, label: 'Verified' },
  rejected: { tone: 'danger', icon: FileX2, label: 'Rejected' },
};

export function DocumentsTab({ caseDetail }: { caseDetail: CaseDetail }) {
  const [previewing, setPreviewing] = useState<DocumentItem | null>(null);

  return (
    <div className="flex flex-col">
      {caseDetail.documents.map((doc) => {
        const meta = STATUS_META[doc.status];
        return (
          <Row key={doc.id} className="items-center py-3">
            <div>
              <div className="text-body-strong font-medium text-text">{doc.name}</div>
              {doc.replacedByBankData ? (
                <div className="text-caption text-text-tertiary">Replaced by consented bank data</div>
              ) : doc.uploadedBy ? (
                <div className="text-caption text-text-tertiary">
                  {doc.uploadedBy}
                  {doc.uploadedAt ? ` · ${format(new Date(doc.uploadedAt), 'd MMM, HH:mm')}` : ''}
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-3">
              <StatusBadge tone={meta.tone} icon={meta.icon} label={meta.label} />
              {doc.status !== 'missing' && !doc.replacedByBankData && (
                <button onClick={() => setPreviewing(doc)} className="text-caption font-medium text-accent-text hover:underline">
                  View
                </button>
              )}
              {doc.status === 'missing' && !doc.replacedByBankData && (
                <button className="flex items-center gap-1 text-caption font-medium text-accent-text hover:underline">
                  <UploadCloud size={13} />
                  Request upload
                </button>
              )}
            </div>
          </Row>
        );
      })}

      <Sheet open={previewing !== null} onOpenChange={(open) => !open && setPreviewing(null)}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{previewing?.name}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border p-8 text-center text-body text-text-tertiary">
            No file preview available in this demo. In production this shows the uploaded document.
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
