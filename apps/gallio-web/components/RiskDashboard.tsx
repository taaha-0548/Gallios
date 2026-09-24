"use client";

import React, { useEffect } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { ScoringResponse } from "@/lib/api";
import { AlertTriangle, Sparkles, CheckCircle2, TrendingUp, DollarSign, Activity } from "lucide-react";
import { StatusPill, type StatusTone } from "./StatusPill";
import { GallioMark } from "./GallioMark";
import { Panel, Group } from "./Surface";

// Counts up from 0 to `value` — driven by a motion value rather than useState,
// so the DOM updates directly on every animation frame without re-rendering
// the React tree (framer-motion's documented pattern for numeric counters).
function AnimatedScore({ value }: { value: number }) {
  const count = useMotionValue(0);
  const rounded = useTransform(count, (latest) => Math.round(latest));

  useEffect(() => {
    const controls = animate(count, value, { duration: 0.9, ease: "easeOut" });
    return controls.stop;
  }, [count, value]);

  return <motion.span>{rounded}</motion.span>;
}

interface RiskDashboardProps {
  data: ScoringResponse | null;
  useCase: string;
}

const SEGMENT_CONFIG: Record<string, { label: string; tone: StatusTone }> = {
  low_risk: { label: "Low risk — approved", tone: "granted" },
  medium_risk: { label: "Medium risk", tone: "pending" },
  high_risk: { label: "Declined", tone: "denied" },
  declined: { label: "Declined", tone: "denied" },
};

function MetricCard({
  icon: Icon,
  label,
  value,
  caption,
}: {
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
  caption: string;
}) {
  return (
    <Group className="gap-1.5">
      <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
        <Icon size={14} className="text-accent" />
        {label}
      </div>
      <div className="font-mono text-[20px] font-semibold text-foreground">{value}</div>
      <div className="text-[11px] text-muted">{caption}</div>
    </Group>
  );
}

export default function RiskDashboard({ data, useCase }: RiskDashboardProps) {
  if (!data) {
    return (
      <Panel className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <GallioMark size={32} className="text-muted" />
        <h3 className="text-[14px] font-medium text-foreground">Ready for underwriting request</h3>
        <p className="max-w-[420px] text-[12.5px] text-muted">
          Select an underwriting product, configure parameters, and run the engine to generate a risk decision.
        </p>
      </Panel>
    );
  }

  const { riskAssessment, explanation, reason } = data;
  const score = riskAssessment.creditScore ?? riskAssessment.smeCreditScore ?? 0;
  const riskSegment = riskAssessment.riskSegment || "medium_risk";
  const scorePercentage = Math.min(Math.max((score / 1000) * 100, 0), 100);
  const segment = SEGMENT_CONFIG[riskSegment] ?? SEGMENT_CONFIG.medium_risk;
  const gaugeColor =
    score >= 700 ? "var(--status-granted)" : score >= 500 ? "var(--status-pending)" : "var(--status-denied)";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[280px_1fr] gap-4">
        <Panel className="flex flex-col items-center justify-center p-6">
          <span className="mb-4 text-[10.5px] font-medium uppercase tracking-wide text-muted">Risk score</span>

          <div className="relative flex h-[140px] w-[140px] items-center justify-center">
            <svg width="140" height="140" viewBox="0 0 150 150">
              <circle cx="75" cy="75" r="65" stroke="var(--border)" strokeWidth="10" fill="none" />
              <circle
                cx="75"
                cy="75"
                r="65"
                stroke={gaugeColor}
                strokeWidth="10"
                fill="none"
                strokeDasharray="408"
                strokeDashoffset={408 - (408 * scorePercentage) / 100}
                strokeLinecap="round"
                transform="rotate(-90 75 75)"
                style={{ transition: "stroke-dashoffset 0.8s ease" }}
              />
            </svg>
            <div className="absolute text-center">
              <div className="font-mono text-display font-bold text-foreground">
                <AnimatedScore value={score} />
              </div>
              <div className="text-[10.5px] text-muted">/ 1000</div>
            </div>
          </div>

          <div className="mt-4">
            <StatusPill tone={segment.tone} label={segment.label} />
          </div>
          <div className="mt-1.5 text-center text-[11.5px] text-muted">
            Reason: <span className="text-foreground">{reason}</span>
          </div>
        </Panel>

        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            icon={DollarSign}
            label={useCase === "bnpl" ? "Recommended credit limit" : "Recommended tenure"}
            value={
              riskAssessment.recommendedCreditLimit ? (
                <>
                  <span className="mr-1 text-[11px] font-normal text-muted">PKR</span>
                  {riskAssessment.recommendedCreditLimit.toLocaleString()}
                </>
              ) : (
                riskAssessment.recommendedLoanTenure || "N/A"
              )
            }
            caption={
              useCase === "bnpl"
                ? "POS checkout limit"
                : `Approved tenure: ${riskAssessment.recommendedLoanTenure || "Standard"}`
            }
          />
          <MetricCard
            icon={TrendingUp}
            label="Debt burden ratio (DBR)"
            value={
              riskAssessment.debtBurdenRatio !== undefined && riskAssessment.debtBurdenRatio !== null
                ? `${(Number(riskAssessment.debtBurdenRatio) * 100).toFixed(1)}%`
                : "N/A"
            }
            caption="Monthly debt vs inflow"
          />
          <MetricCard
            icon={Activity}
            label="Loan-to-value (LTV) ratio"
            value={
              riskAssessment.loanToValueRatio !== undefined && riskAssessment.loanToValueRatio !== null
                ? `${(Number(riskAssessment.loanToValueRatio) * 100).toFixed(1)}%`
                : "N/A"
            }
            caption="Collateral coverage ratio"
          />
          <MetricCard
            icon={CheckCircle2}
            label="SME business health score"
            value={
              riskAssessment.businessHealthScore !== undefined && riskAssessment.businessHealthScore !== null
                ? `${riskAssessment.businessHealthScore} / 100`
                : "N/A"
            }
            caption="Tax & merchant turnover"
          />
        </div>
      </div>

      <div className="rounded border border-accent/30 bg-accent/[0.04] p-5 shadow-panel">
        <div className="mb-2 flex items-center gap-2">
          <Sparkles size={16} className="text-accent" />
          <h3 className="text-[13.5px] font-semibold text-foreground">AI underwriting summary</h3>
        </div>
        <p className="whitespace-pre-line text-[13px] leading-relaxed text-foreground/90">{explanation}</p>
      </div>

      {riskAssessment.flags && riskAssessment.flags.length > 0 && (
        <Group>
          <h3 className="text-[12.5px] font-semibold text-foreground">Underwriting risk flags</h3>
          <div className="flex flex-wrap gap-2">
            {riskAssessment.flags.map((flag, idx) => {
              const severe = flag.includes("HARD_STOP") || flag.includes("DEGRADE");
              return (
                <span
                  key={idx}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11.5px] font-medium ${
                    severe
                      ? "border-status-denied/30 bg-status-denied/10 text-status-denied"
                      : "border-status-granted/25 bg-status-granted/10 text-status-granted"
                  }`}
                >
                  {severe ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
                  {flag}
                </span>
              );
            })}
          </div>
        </Group>
      )}
    </div>
  );
}
