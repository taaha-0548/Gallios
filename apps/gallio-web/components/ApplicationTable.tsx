"use client";

import React, { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Search, Filter } from "lucide-react";
import { getConsentDisplayState } from "@/lib/consents";
import { Button } from "@/components/ui/button";
import { StatusPill, type StatusTone } from "./StatusPill";
import { Panel, Group } from "./Surface";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface LoanApplication {
  id: string;
  applicantName: string;
  cnic: string;
  product: string;
  requestedAmount: number;
  score: number;
  status: "approved" | "under_review" | "declined";
  date: string;
}

interface ApplicationTableProps {
  partnerToken: string;
  onNewApplication: () => void;
  onSelectApplication: (app: LoanApplication) => void;
}

const DECISION_LABEL: Record<LoanApplication["status"], string> = {
  approved: "Approved",
  under_review: "Manual review",
  declined: "Declined",
};

const DECISION_TONE: Record<LoanApplication["status"], StatusTone> = {
  approved: "granted",
  under_review: "pending",
  declined: "denied",
};

const AVATAR_TINTS = [
  "bg-accent/15 text-accent",
  "bg-status-revoked/15 text-status-revoked",
  "bg-status-pending/15 text-status-pending",
  "bg-status-denied/15 text-status-denied",
];

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

// Deterministic tint keyed to the applicant's own identity (CNIC — more
// uniquely identifying than name) rather than row position, so a given
// applicant keeps the same color regardless of sort/filter/search order.
function tintFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TINTS[hash % AVATAR_TINTS.length];
}

function ConsentStatusCell() {
  // Sample data has no real consentId yet (no backend Cases table exists — see plan scope notes),
  // so every row honestly renders "not connected": no consent record exists for a customer until
  // staff open the case and request one. Reusing getConsentDisplayState(null) here (rather than a
  // hardcoded string) keeps this cell's label in sync if that mapping function's copy ever changes.
  // Deliberately plain text, not a StatusPill: every row shows the same value right now (there's
  // no per-case consent data to differentiate on), so a colored pill in every row would read as
  // a real status competing with Decision, rather than "not yet applicable."
  const displayState = getConsentDisplayState(null);
  const label = displayState === "not_connected" ? "Consent required" : displayState;
  return <span className="text-[11.5px] text-muted">{label}</span>;
}

// Demo rows only. CNICs use the reserved 999xx region prefix (never issued by
// NADRA) so no row can be mistaken for, or collide with, a real applicant.
const SAMPLE_APPLICATIONS: LoanApplication[] = [
  {
    id: "APP-98421",
    applicantName: "Kashif Iqbal",
    cnic: "99901-1234567-1",
    product: "BNPL Instant Credit",
    requestedAmount: 250000,
    score: 783,
    status: "approved",
    date: "2026-08-05",
  },
  {
    id: "APP-98422",
    applicantName: "Tariq Mahmood",
    cnic: "99902-9876543-1",
    product: "Auto Loan Financing",
    requestedAmount: 1800000,
    score: 640,
    status: "under_review",
    date: "2026-08-04",
  },
  {
    id: "APP-98423",
    applicantName: "Al-Rehman Enterprises",
    cnic: "BRN-424012222224",
    product: "SME Commercial Credit",
    requestedAmount: 5000000,
    score: 710,
    status: "approved",
    date: "2026-08-04",
  },
  {
    id: "APP-98424",
    applicantName: "Bilal Ahmed",
    cnic: "99904-5544332-9",
    product: "Mortgage Home Loan",
    requestedAmount: 12000000,
    score: 490,
    status: "declined",
    date: "2026-08-03",
  },
];

export default function ApplicationTable({ onNewApplication, onSelectApplication }: ApplicationTableProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<Set<LoanApplication["status"]>>(
    new Set(["approved", "under_review", "declined"]),
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SAMPLE_APPLICATIONS.filter((app) => {
      if (!statusFilter.has(app.status)) return false;
      if (!q) return true;
      return (
        app.applicantName.toLowerCase().includes(q) ||
        app.cnic.toLowerCase().includes(q) ||
        app.id.toLowerCase().includes(q)
      );
    });
  }, [query, statusFilter]);

  const counts = useMemo(
    () => ({
      approved: SAMPLE_APPLICATIONS.filter((a) => a.status === "approved").length,
      under_review: SAMPLE_APPLICATIONS.filter((a) => a.status === "under_review").length,
      declined: SAMPLE_APPLICATIONS.filter((a) => a.status === "declined").length,
    }),
    [],
  );
  const totalCount = SAMPLE_APPLICATIONS.length;

  function toggleStatus(status: LoanApplication["status"]) {
    setStatusFilter((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Underwriting applications</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            {SAMPLE_APPLICATIONS.length} cases processed through Gallios Open Finance
          </p>
        </div>
        <Button onClick={onNewApplication}>
          <Plus size={15} />
          New case
        </Button>
      </div>

      <Group>
        <div className="flex items-end gap-8">
          {/* Manual review is the focal number: it's the actionable queue an
              underwriter needs to see first. Approved/Declined are resolved
              states — informative, but not what needs attention right now. */}
          <div>
            <div className="text-micro uppercase tracking-wide text-muted">Manual review</div>
            <div className="mt-1 font-mono text-display font-semibold text-status-pending">
              {counts.under_review}
            </div>
          </div>
          <div className="flex gap-6 pb-1">
            <div>
              <div className="text-micro uppercase tracking-wide text-muted">Approved</div>
              <div className="mt-1 font-mono text-md font-semibold text-status-granted">{counts.approved}</div>
            </div>
            <div>
              <div className="text-micro uppercase tracking-wide text-muted">Declined</div>
              <div className="mt-1 font-mono text-md font-semibold text-status-denied">{counts.declined}</div>
            </div>
          </div>
        </div>
        <div className="flex h-[2.5px] overflow-hidden">
          <div className="bg-status-granted" style={{ width: `${(counts.approved / totalCount) * 100}%` }} />
          <div className="bg-status-pending" style={{ width: `${(counts.under_review / totalCount) * 100}%` }} />
          <div className="bg-status-denied" style={{ width: `${(counts.declined / totalCount) * 100}%` }} />
        </div>
      </Group>

      <div className="flex items-center gap-3">
        <div className="flex flex-1 items-center gap-2 rounded-sm border border-border bg-background px-2.5 py-1.5 focus-within:border-accent">
          <Search size={14} className="shrink-0 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by customer name, CNIC, or application ID..."
            className="w-full bg-transparent text-[12.5px] text-foreground placeholder:text-muted focus:outline-none"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 text-[12px] text-muted transition-colors hover:text-foreground">
              <Filter size={13} />
              Filter status
              {statusFilter.size < 3 && (
                <span className="rounded-full bg-accent/15 px-1.5 text-[10px] font-medium text-accent">
                  {statusFilter.size}
                </span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[180px]">
            <DropdownMenuLabel>Decision status</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {(Object.keys(DECISION_LABEL) as LoanApplication["status"][]).map((status) => (
              <DropdownMenuCheckboxItem
                key={status}
                checked={statusFilter.has(status)}
                onCheckedChange={() => toggleStatus(status)}
                onSelect={(e) => e.preventDefault()}
              >
                {DECISION_LABEL[status]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Panel className="overflow-hidden rounded-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-border bg-surface text-[10.5px] uppercase tracking-wide text-muted">
                <th className="px-4 py-3 font-medium">Application</th>
                <th className="px-4 py-3 font-medium">Applicant</th>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 text-right font-medium">Score</th>
                <th className="px-4 py-3 font-medium">Decision</th>
                <th className="px-4 py-3 font-medium">Consent</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[12.5px] text-muted">
                    No applications match your search or filters.
                  </td>
                </tr>
              )}
              <AnimatePresence initial={false}>
                {filtered.map((app, idx) => (
                  <motion.tr
                    key={app.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, delay: idx * 0.025, ease: "easeOut" }}
                    whileHover={{ scale: 1.003 }}
                    whileTap={{ scale: 0.997 }}
                    className="cursor-pointer border-b border-border transition-colors last:border-b-0 hover:bg-white/[0.03]"
                    onClick={() => onSelectApplication(app)}
                  >
                  <td className="px-4 py-3.5 font-mono text-accent">{app.id}</td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div
                        // Squircle approximation (a continuous-curvature superellipse needs
                        // clip-path; this border-radius reading is close enough at 28px and
                        // avoids cross-browser clip-path risk for a badge this small).
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[30%] text-[10.5px] font-semibold ${tintFor(app.cnic)}`}
                      >
                        {initialsOf(app.applicantName)}
                      </div>
                      <div>
                        <div className="font-medium text-foreground">{app.applicantName}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted">{app.cnic}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-muted">{app.product}</td>
                  <td className="px-4 py-3.5 text-right font-mono font-medium text-foreground">
                    <span className="mr-1 text-[10px] font-normal text-muted">PKR</span>
                    {app.requestedAmount.toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-semibold text-foreground">
                    {app.score}
                    <span className="text-[10px] font-normal text-muted">/1000</span>
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusPill tone={DECISION_TONE[app.status]} label={DECISION_LABEL[app.status]} />
                  </td>
                  <td className="px-4 py-3.5">
                    <ConsentStatusCell />
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <motion.button
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.96 }}
                      className="rounded-sm border border-border px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:border-accent hover:text-accent"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectApplication(app);
                      }}
                    >
                      View
                    </motion.button>
                  </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
