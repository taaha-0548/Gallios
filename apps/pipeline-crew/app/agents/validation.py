"""Validation Agent: turns raw fragments into clean, normalised ``aggregatedData``
plus a data-quality report (SPEC 4.2).

Checks: schema (already enforced by the typed fragment), domain/institution
mismatch, duplicate sources, missing required domains, non-PKR currency,
non-ISO dates and impossible (negative) amounts. The output envelope is the
same Payload D that platform-core's AggregationService builds, so AI Core's
contract is unchanged.
"""

from __future__ import annotations

import copy
import re
from datetime import datetime, timezone
from typing import Any

from app.agents.base import AuditSpec, PlatformAgent, StepContext
from app.hashing import hash_payload
from app.observability import metrics
from app.schemas import (
    AggregatedData,
    AuditEventType,
    DataQualityIssue,
    DataQualityReport,
    DomainAggregate,
    DomainInstitutionEntry,
    SourceFetchResult,
    Step,
    SubjectContext,
    ValidationInput,
    ValidationOutput,
)
from app.use_cases import required_domains

# Static reference rates (PKR per unit) - a PoC stand-in for an FX service.
FX_TO_PKR = {"PKR": 1.0, "USD": 278.0, "EUR": 301.0, "GBP": 352.0, "AED": 75.7, "SAR": 74.1}

# Money-valued feature keys emitted by the providers (docs/PAYLOADS_BY_USE_CASE.md).
MONEY_KEYS = {
    "totalBalance", "currentBalance", "avgMonthlyInflow", "avgMonthlyOutflow", "monthlyIncomeEstimate",
    "monthlyDebtService", "outstandingBalance", "creditLimit", "minimumDue", "avgBalance", "monthlyInstallment",
    "principalAmount", "maturityAmount", "annualIncomeDeclared", "annualTurnoverDeclared", "totalOutstanding",
    "declaredAnnualIncome", "taxPaid", "taxableIncome", "annualSalesTaxPaid", "annualTaxableSales",
    "avgMonthlySpend", "avgRechargeAmount", "outstandingAmount", "arrearsAmount", "avgMonthlyBill",
    "totalPortfolioValue", "dividendIncome12m", "avgOrderValue", "gmvLast90d",
}
NON_NEGATIVE_KEYS = MONEY_KEYS | {"monthsOfHistory", "tenureMonths", "delinquencies30d", "delinquencies90d", "activeDefaults"}
_DATE_KEY = re.compile(r"(Date|date|At)$")
_DMY = re.compile(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$")
_YMD_SLASH = re.compile(r"^(\d{4})/(\d{1,2})/(\d{1,2})$")


class ValidationAgent(PlatformAgent[ValidationInput, ValidationOutput]):
    step = Step.VALIDATION
    role = "Data Quality Analyst"
    goal = "Hand downstream agents clean, normalised, de-duplicated data with an honest quality score."
    backstory = "Knows every provider payload shape and refuses to let malformed data reach the model."

    async def run(self, data: ValidationInput, ctx: StepContext) -> ValidationOutput:
        issues: list[DataQualityIssue] = []
        normalized = 0
        required = required_domains(data.use_case)
        requested_pairs = {(s.domain, s.institution_id) for s in data.sources}

        seen: set[tuple[str, str]] = set()
        duplicates: list[str] = []
        accepted: list[SourceFetchResult] = []
        for src in data.sources:
            key = (src.domain, src.institution_id)
            if key in seen:
                duplicates.append(f"{src.domain}:{src.institution_id}")
                issues.append(DataQualityIssue(code="DUPLICATE_SOURCE", domain=src.domain, institution_id=src.institution_id, detail="Same institution supplied twice; kept the first", severity="warning"))
                continue
            seen.add(key)
            if src.fragment is None:
                if src.status != "ok":
                    issues.append(DataQualityIssue(code=f"SOURCE_{src.status.upper()}", domain=src.domain, institution_id=src.institution_id, detail=f"Source returned no usable fragment ({src.status})", severity="warning"))
                continue
            frag = src.fragment
            if (frag.domain, frag.institutionId) not in requested_pairs:
                issues.append(DataQualityIssue(code="SOURCE_MISMATCH", domain=frag.domain, institution_id=frag.institutionId, detail="Fragment does not match the requested connection; discarded", severity="error"))
                continue
            if frag.schemaVersion != 1:
                issues.append(DataQualityIssue(code="UNSUPPORTED_SCHEMA", domain=frag.domain, institution_id=frag.institutionId, detail=f"schemaVersion {frag.schemaVersion}", severity="error"))
                continue
            if src.status != "ok":
                denial = frag.holderStatus.denialReason or "sharing_not_allowed"
                issues.append(DataQualityIssue(code="HOLDER_DENIED", domain=frag.domain, institution_id=frag.institutionId, detail=denial, severity="warning"))
                continue

            clean_features, n, feature_issues = _normalise_features(frag.features, frag.domain, frag.institutionId)
            normalized += n
            issues.extend(feature_issues)
            accepted.append(src.model_copy(update={"fragment": frag.model_copy(update={"features": clean_features})}))

        aggregated = _build_aggregated(data, required, accepted)
        present = [d for d in required if d not in aggregated.degraded_domains]
        for d in aggregated.degraded_domains:
            issues.append(DataQualityIssue(code="MISSING_REQUIRED_DOMAIN", domain=d, detail="No usable data for a required domain", severity="error" if d == "banking" else "warning"))

        report = DataQualityReport(
            score=_dq_score(len(present), len(required), issues),
            required_domains=required,
            present_domains=present,
            missing_domains=list(aggregated.degraded_domains),
            duplicate_sources=duplicates,
            normalized_values=normalized,
            issues=issues,
        )
        metrics.DATA_QUALITY.labels(use_case=data.use_case).observe(report.score)
        return ValidationOutput(aggregated_data=aggregated, dq_report=report, aggregated_hash=hash_payload(aggregated.to_ai_core_payload()))

    def audit(self, data: ValidationInput, output: ValidationOutput) -> AuditSpec:
        return AuditSpec(
            event_type=AuditEventType.DATA_VALIDATED,
            hashed={"aggregated_hash": output.aggregated_hash, "dq": output.dq_report},
            metadata={
                "aggregated_hash": output.aggregated_hash,
                "dq_score": round(output.dq_report.score, 4),
                "missing_domains": ",".join(output.dq_report.missing_domains) or None,
                "issues": len(output.dq_report.issues),
            },
        )

    def span_attributes(self, output: ValidationOutput) -> dict:
        return {
            "gallio.dq.score": output.dq_report.score,
            "gallio.dq.missing_domains": len(output.dq_report.missing_domains),
            "gallio.dq.issues": len(output.dq_report.issues),
        }


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def _dq_score(present: int, required: int, issues: list[DataQualityIssue]) -> float:
    coverage = present / required if required else 1.0
    penalty = sum(0.1 if i.severity == "error" else 0.02 if i.severity == "warning" else 0 for i in issues if i.code != "MISSING_REQUIRED_DOMAIN")
    return round(max(0.0, min(1.0, coverage - penalty)), 4)


def _normalise_features(features: dict[str, Any], domain: str, institution: str) -> tuple[dict[str, Any], int, list[DataQualityIssue]]:
    out = copy.deepcopy(features)
    issues: list[DataQualityIssue] = []
    count = 0

    currency = str(out.get("currency", "PKR")).upper()
    rate = FX_TO_PKR.get(currency)
    if rate is None:
        issues.append(DataQualityIssue(code="UNKNOWN_CURRENCY", domain=domain, institution_id=institution, detail=f"Currency {currency} has no reference rate; values left as-is", severity="error"))
        rate = 1.0

    def walk(node: Any) -> Any:
        nonlocal count
        if isinstance(node, dict):
            for k, v in list(node.items()):
                if isinstance(v, (dict, list)):
                    node[k] = walk(v)
                    continue
                if k in MONEY_KEYS and isinstance(v, (int, float)) and not isinstance(v, bool) and rate != 1.0:
                    node[k] = round(v * rate, 2)
                    count += 1
                if k in NON_NEGATIVE_KEYS and isinstance(node[k], (int, float)) and not isinstance(node[k], bool) and node[k] < 0:
                    issues.append(DataQualityIssue(code="NEGATIVE_VALUE", domain=domain, institution_id=institution, detail=f"{k} < 0 clamped to 0", severity="warning"))
                    node[k] = 0
                    count += 1
                if isinstance(v, str) and _DATE_KEY.search(k):
                    iso = _to_iso_date(v)
                    if iso is None:
                        issues.append(DataQualityIssue(code="UNPARSEABLE_DATE", domain=domain, institution_id=institution, detail=f"{k} is not a recognisable date", severity="info"))
                    elif iso != v:
                        node[k] = iso
                        count += 1
            return node
        if isinstance(node, list):
            return [walk(x) for x in node]
        return node

    out = walk(out)
    if "currency" in out and currency != "PKR" and currency in FX_TO_PKR:
        out["currency"] = "PKR"
        out["originalCurrency"] = currency
        count += 1
    return out, count, issues


def _to_iso_date(value: str) -> str | None:
    v = value.strip()
    if not v:
        return None
    try:
        if "T" in v:
            dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
            return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if dt.tzinfo else v
        datetime.strptime(v[:10], "%Y-%m-%d")
        return v
    except ValueError:
        pass
    if m := _DMY.match(v):
        d, mth, y = (int(x) for x in m.groups())
    elif m := _YMD_SLASH.match(v):
        y, mth, d = (int(x) for x in m.groups())
    elif re.fullmatch(r"\d{4}-\d{2}", v):  # year-month periods (e.g. lastReturnPeriod)
        return v
    else:
        return None
    try:
        return datetime(y, mth, d).strftime("%Y-%m-%d")
    except ValueError:
        return None


def _build_aggregated(data: ValidationInput, required: list[str], accepted: list[SourceFetchResult]) -> AggregatedData:
    """Python port of platform-core ``AggregationService.aggregate`` (keep in sync)."""
    app_data = data.application_data
    domains: dict[str, Any] = {}
    degraded: list[str] = []
    for domain in required:
        entries = sorted(
            (
                DomainInstitutionEntry(institutionId=s.institution_id, holderStatus=s.fragment.holderStatus, features=s.fragment.features)
                for s in accepted
                if s.domain == domain and s.fragment is not None
            ),
            key=lambda e: e.institutionId,
        )
        if not entries:
            degraded.append(domain)
            continue
        domains[domain] = DomainAggregate(institutions=entries, rollup=_rollup(domain, entries)).model_dump(mode="json")

    return AggregatedData(
        schemaVersion=1,
        correlationId=data.application_id,
        useCase=data.use_case,
        fetchedAt=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        subjectContext=SubjectContext(
            customerId=data.customer_id,
            subjectType="business" if data.customer_id.startswith("NTN-") else "individual",
        ),
        degraded_domains=degraded,
        loanContext=app_data.loanContext,
        applicantFinancials=app_data.applicantFinancials,
        vehicleDetails=app_data.vehicleDetails,
        propertyDetails=app_data.propertyDetails,
        **domains,
    )


def _num(v: Any) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _rollup(domain: str, entries: list[DomainInstitutionEntry]) -> dict[str, Any]:
    if domain == "banking":
        total_balance = income = debt = 0.0
        for e in entries:
            f = e.features
            total_balance += _num(f["totalBalance"]) if "totalBalance" in f else sum(_num(a.get("currentBalance")) for a in f.get("accounts", []) or [])
            income += _num(f.get("monthlyIncomeEstimate"))
            debt += _num(f.get("monthlyDebtService"))
        return {
            "institutionCount": len(entries),
            "totalBalance": total_balance,
            "monthlyIncomeEstimate": income,
            "monthlyDebtService": debt,
        }
    if domain == "wallet":
        bal = inflow = outflow = 0.0
        for e in entries:
            for w in e.features.get("wallets", []) or []:
                bal += _num(w.get("avgBalance"))
                inflow += _num(w.get("avgMonthlyInflow"))
                outflow += _num(w.get("avgMonthlyOutflow"))
        return {
            "institutionCount": len(entries),
            "totalAvgBalance": bal,
            "totalAvgMonthlyInflow": inflow,
            "totalAvgMonthlyOutflow": outflow,
        }
    return {"institutionCount": len(entries)}
