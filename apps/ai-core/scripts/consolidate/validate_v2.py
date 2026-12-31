"""Validate the v2 consolidated datasets, metadata, inventory and raw-file provenance.

Usage:
    python -I validate_v2.py <consolidated_dir> <raw_dir> <provenance_dir>

Writes <consolidated_dir>/validation_report.json and replaces the Validation section of
consolidation_report.md. Exit code 1 if any check fails.
"""
from __future__ import annotations

import collections
import datetime as dt
import hashlib
import json
import os
import re
import sys

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sources_v2 import (LC_IDENT, LC_POST_OUTCOME, PROSPER_IDENT, PROSPER_POST_OUTCOME, SBA_FOIA_IDENT,  # noqa: E402
                        SBA_FOIA_POST_OUTCOME, SBANAT_IDENT, SBANAT_POST_OUTCOME)

USE_CASES = ["bnpl", "car_loan", "home_loan", "sme_lending"]
FORBIDDEN = {
    "lc": set(LC_POST_OUTCOME + LC_IDENT), "prosper": set(PROSPER_POST_OUTCOME + PROSPER_IDENT),
    "sbafoia": set(SBA_FOIA_POST_OUTCOME + SBA_FOIA_IDENT), "sbanat": set(SBANAT_POST_OUTCOME + SBANAT_IDENT),
    "hc": {"application_date", "TARGET"}, "lt": {"loan_default"}, "sgc": {"kredit"},
}
results: list[dict] = []


def check(name: str, ok: bool, detail="") -> None:
    results.append({"check": name, "passed": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + (f" :: {detail}" if detail and not ok else ""), flush=True)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_dataset(out: str, uc: str) -> dict:
    meta = json.load(open(os.path.join(out, "metadata", f"{uc}_metadata.json"), encoding="utf8"))
    path = os.path.join(out, f"{uc}_dataset.csv")
    with open(path, "rb") as fh:
        nul = sum(chunk.count(b"\x00") for chunk in iter(lambda: fh.read(1 << 24), b""))
    check(f"{uc}: file has no NUL bytes (write integrity)", nul == 0, f"{nul} NUL bytes")
    header = list(pd.read_csv(path, nrows=0).columns)
    check(f"{uc}: header matches metadata columns", header == [c["name"] for c in meta["columns"]])
    forbidden = [c for c in header if "__" in c and c.split("__", 1)[1] in FORBIDDEN.get(c.split("__")[0], set())]
    forbidden += [c for c in header if c.startswith("lc__hardship_")]
    check(f"{uc}: no leakage / identifier columns", not forbidden, str(forbidden))
    rows, uids, nonnull = 0, set(), collections.Counter()
    by_source, bad_target, bad_pk, bad_ccy, bad_uc, neg_amt = collections.Counter(), 0, 0, 0, 0, 0
    ccy_by_source = {s["source_id"]: s["currency"] for s in meta["sources"]}
    fits = set()
    dup = 0
    for ch in pd.read_csv(path, dtype=str, keep_default_na=False, na_values=[""], chunksize=200_000, low_memory=False):
        rows += len(ch)
        nonnull.update(ch.notna().sum().to_dict())
        before = len(uids)
        uids.update(ch["record_uid"])
        dup += len(ch) - (len(uids) - before)
        by_source.update(ch["source_id"].value_counts().to_dict())
        bad_target += int((~ch["target_default"].isin(["0", "1"])).sum())
        bad_pk += int(((ch["is_pakistan"] == "True") != (ch["country_iso3"] == "PAK")).sum())
        bad_pk += int((ch["is_pakistan"] == "True").sum())  # no Pakistani rows are expected in this release
        bad_ccy += int((ch["currency_iso4217"] != ch["source_id"].map(ccy_by_source)).sum())
        bad_uc += int((ch["use_case"] != uc).sum())
        neg_amt += int((pd.to_numeric(ch["loan_amount"], errors="coerce") < 0).sum())
        fits.update(ch["product_fit"].unique())
        for c in ("target_definition", "source_id", "country_iso3", "currency_iso4217", "outcome_status_original"):
            if ch[c].isna().any():
                check(f"{uc}: {c} never empty", False, f"{int(ch[c].isna().sum())} empty in a chunk")
    check(f"{uc}: row count matches metadata", rows == meta["record_count"], f"{rows} vs {meta['record_count']}")
    check(f"{uc}: record_uid unique", dup == 0, f"{dup} duplicates")
    check(f"{uc}: target_default in {{0,1}} and never empty", bad_target == 0, f"{bad_target} bad")
    check(f"{uc}: is_pakistan consistent (and False: no Pakistani rows)", bad_pk == 0, f"{bad_pk} bad")
    check(f"{uc}: currency matches source registry", bad_ccy == 0, f"{bad_ccy} bad")
    check(f"{uc}: use_case column constant", bad_uc == 0)
    check(f"{uc}: loan_amount non-negative", neg_amt == 0, f"{neg_amt} negative")
    check(f"{uc}: product_fit values valid", fits <= {"direct", "close_proxy", "proxy"}, str(fits))
    meta_src = {s["source_id"]: s["records_included"] for s in meta["sources"]}
    check(f"{uc}: per-source counts match metadata", dict(by_source) == meta_src, f"{dict(by_source)} vs {meta_src}")
    mism = [c["name"] for c in meta["columns"] if nonnull.get(c["name"], 0) != c["non_null"]]
    check(f"{uc}: per-column non-null counts match metadata", not mism, str(mism[:10]))
    empty_desc = [c["name"] for c in meta["columns"] if not c.get("description")]
    check(f"{uc}: every column has a description", not empty_desc, str(empty_desc[:10]))
    for s in meta["sources"]:
        for k in ("original_url", "licence", "target_definition", "currency", "country_iso3", "provenance_file"):
            if not s.get(k):
                check(f"{uc}: source {s['source_id']} has {k}", False)
    return {"rows": rows, "columns": len(header), "by_source": dict(by_source)}


def validate_inventory(out: str, totals: dict) -> None:
    inv = pd.read_csv(os.path.join(out, "dataset_inventory.csv"))
    check("inventory: source_id unique", inv["source_id"].is_unique)
    cons = inv[inv["status"] == "consolidated"]
    for uc, t in totals.items():
        n = sum(json.loads(r).get(uc, 0) for r in cons["records_by_use_case"])
        check(f"inventory: consolidated records for {uc} match file", n == t["rows"], f"{n} vs {t['rows']}")
    bad_url = [u for u in inv["original_url"].dropna() if not re.match(r"https?://", str(u))]
    check("inventory: URLs are http(s)", not bad_url, str(bad_url))
    missing_prov = [p for p in inv["provenance_file"].dropna() if p and not os.path.exists(os.path.join(out, "..", "..", p))]
    check("inventory: referenced provenance files exist", not missing_prov, str(missing_prov))
    check("inventory: every row has status and reason", inv["status"].notna().all() and inv["status_reason"].notna().all())


def validate_provenance(raw: str, prov: str) -> None:
    for f in sorted(os.listdir(prov)):
        rec = json.load(open(os.path.join(prov, f), encoding="utf8"))
        sid = rec["source_id"]
        bad = []
        for fr in rec.get("files", []):
            p = os.path.join(raw, sid, fr["file"])
            if not os.path.exists(p):
                bad.append(f"missing {fr['file']}")
            elif os.path.getsize(p) != fr["bytes"] or sha256(p) != fr["sha256"]:
                bad.append(f"changed {fr['file']}")
        check(f"provenance: raw files of {sid} unchanged (size + SHA-256)", not bad, str(bad))


def main() -> None:
    out, raw, prov = (os.path.abspath(p) for p in sys.argv[1:4])
    for f in [f"{uc}_dataset.csv" for uc in USE_CASES] + [f"metadata/{uc}_metadata.json" for uc in USE_CASES] + \
             ["dataset_inventory.csv", "consolidation_report.md"]:
        check(f"exists: {f}", os.path.exists(os.path.join(out, f)))
    totals = {uc: validate_dataset(out, uc) for uc in USE_CASES}
    validate_inventory(out, totals)
    validate_provenance(raw, prov)
    passed = sum(r["passed"] for r in results)
    report = {"validated_at_utc": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
              "checks": len(results), "passed": passed, "failed": len(results) - passed,
              "datasets": totals, "results": results}
    json.dump(report, open(os.path.join(out, "validation_report.json"), "w", encoding="utf8"), indent=2)
    md_path = os.path.join(out, "consolidation_report.md")
    md = open(md_path, encoding="utf8").read()
    fails = [r for r in results if not r["passed"]]
    section = ("<!-- VALIDATION -->\n## Validation\n\n"
               f"Run {report['validated_at_utc']} by `validate_v2.py`: **{passed} of {len(results)} checks passed**"
               + (".\n\n" if not fails else f"; {len(fails)} failed:\n\n" + "\n".join(
                   f"- {r['check']}: {r['detail']}" for r in fails) + "\n\n")
               + "Checks: headers vs metadata, row and per-source counts, per-column fill counts, record_uid "
                 "uniqueness, label values, currency and country consistency, absence of leakage and identifier "
                 "columns, inventory totals and URLs, and SHA-256 of every raw file against its provenance record.\n"
                 "<!-- /VALIDATION -->")
    md = re.sub(r"<!-- VALIDATION -->.*<!-- /VALIDATION -->", lambda _: section, md, flags=re.S)
    open(md_path, "w", encoding="utf8").write(md)
    print(f"{passed}/{len(results)} checks passed")
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    main()
