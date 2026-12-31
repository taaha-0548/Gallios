"""Write provenance records for raw sources downloaded before the v2 consolidation.

Usage:
    python -I backfill_provenance.py <raw_dir> <provenance_dir>

Only facts recoverable from the project are recorded: file sizes and SHA-256 hashes, file
modification times, and - for Hugging Face downloads - the mirror commit and download time from the
huggingface_hub cache (`.cache/huggingface/download/*.metadata`). Where the project holds no record
of a source's origin, the record says so instead of guessing.
"""
from __future__ import annotations

import datetime as dt
import glob
import hashlib
import json
import os
import sys

EXISTING = {
    "home_credit": {
        "publisher": "Home Credit Group, Kaggle competition 'Home Credit Default Risk' (2018)",
        "original_url": "https://www.kaggle.com/c/home-credit-default-risk",
        "mirror_url": "https://huggingface.co/datasets/mohameddhameem/home-credit-default-risk",
        "licence_as_stated": "Kaggle competition rules (data for the competition / non-commercial research). The HF "
                             "mirror is tagged apache-2.0 but a mirror cannot relicense the data; the competition "
                             "rules govern.",
        "notes": "Mirror table 'application_train_dated' adds a column 'application_date' that is not in the Kaggle "
                 "original; its derivation is undocumented, so the consolidation drops it.",
    },
    "lt_vehicle_loan": {
        "publisher": "L&T Financial Services vehicle-loan data (Analytics Vidhya hackathon, 2019), via Kaggle",
        "original_url": "https://www.kaggle.com/datasets/avikpaul4u/vehicle-loan-default-prediction",
        "mirror_url": "https://raw.githubusercontent.com/xavierigneous/Vehicle-Loan-Default-Prediction/HEAD/Data/train.csv",
        "licence_as_stated": "Not stated by the GitHub mirror. Hackathon data: research/educational use; verify "
                             "before redistribution or commercial use.",
    },
    "lending_club": {
        "publisher": "LendingClub loans 2007-2014 (Kaggle devanshi23/loan-data-2007-2014)",
        "original_url": "https://www.kaggle.com/datasets/devanshi23/loan-data-2007-2014",
        "mirror_url": "https://huggingface.co/datasets/zafar0171/loan_default_dataset",
        "licence_as_stated": "HF mirror tagged MIT; LendingClub published the data publicly. Verify before "
                             "commercial use.",
        "notes": "Superseded in the v2 consolidation by lending_club_2007_2018 (a superset).",
    },
    "sba_national": {
        "publisher": "U.S. SBA 7(a) loans FY1962-2014 as prepared by Li, Mickel & Taylor (2018), "
                     "Journal of Statistics Education 26(1)",
        "original_url": "https://www.kaggle.com/datasets/mirbektoktogaraev/should-this-loan-be-approved-or-denied",
        "mirror_url": "https://huggingface.co/datasets/MaddRaf/SBAnational",
        "licence_as_stated": "Underlying SBA FOIA data is a U.S. Government Work (public domain); the Kaggle page "
                             "and HF mirror state no further licence.",
    },
    "pk_ecommerce": {
        "publisher": "Pakistan's Largest E-Commerce Dataset (2016-18), cleaned derivative",
        "original_url": "https://www.kaggle.com/datasets/zusmani/pakistans-largest-ecommerce-dataset",
        "mirror_url": "https://huggingface.co/datasets/sajeelkazmi/PakistanBiggestEcommerceDatasetCleaned",
        "licence_as_stated": "HF mirror tagged CC BY-NC 4.0 (non-commercial).",
    },
    "pbs_hies_2024_25": {
        "publisher": "Pakistan Bureau of Statistics, Household Integrated Economic Survey (HIES) 2024-25",
        "original_url": "https://www.pbs.gov.pk/wp-content/uploads/2020/07/Stata-data-1.zip",
        "mirror_url": None,
        "licence_as_stated": "PBS microdata dissemination policy; cite PBS HIES 2024-25.",
    },
}
UNRECORDED = ["paysim", "ibm_telco", "berka", "fed_scf_2022", "olist"]


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def iso(ts: float) -> str:
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).replace(microsecond=0).isoformat()


def files_of(folder: str) -> list[dict]:
    out = []
    for path in sorted(glob.glob(os.path.join(folder, "**", "*"), recursive=True)):
        if not os.path.isfile(path) or f"{os.sep}.cache{os.sep}" in path:
            continue
        rel = os.path.relpath(path, folder).replace(os.sep, "/")
        rec = {"file": rel, "bytes": os.path.getsize(path), "sha256": sha256(path),
               "file_mtime_utc": iso(os.path.getmtime(path))}
        meta = os.path.join(folder, ".cache", "huggingface", "download", rel + ".metadata")
        if os.path.exists(meta):
            lines = open(meta, encoding="utf8").read().split("\n")
            rec.update({"hf_mirror_commit": lines[0], "hf_etag": lines[1],
                        "retrieved_at_utc": iso(float(lines[2]))})
        out.append(rec)
    return out


def main() -> None:
    raw, prov = (os.path.abspath(p) for p in sys.argv[1:3])
    os.makedirs(prov, exist_ok=True)
    for name, spec in EXISTING.items():
        folder = os.path.join(raw, name)
        if not os.path.isdir(folder):
            print(f"missing {folder}")
            continue
        rec = {"source_id": name, **spec, "raw_folder": f"raw/{name}",
               "download_script": "apps/ai-core/scripts/build_dataset/download_sources.py",
               "files": files_of(folder)}
        json.dump(rec, open(os.path.join(prov, f"{name}.json"), "w", encoding="utf8"), indent=2)
        print(f"wrote {name}")
    for name in UNRECORDED:
        folder = os.path.join(raw, name)
        if not os.path.isdir(folder):
            continue
        rec = {"source_id": name, "publisher": None, "original_url": None, "mirror_url": None,
               "licence_as_stated": None,
               "notes": "Origin not recorded anywhere in this project (no download script or URL in the repo or "
                        "its git history). Not used by any consolidated dataset. Establish its origin and licence "
                        "before any use.",
               "raw_folder": f"raw/{name}", "files": files_of(folder)}
        json.dump(rec, open(os.path.join(prov, f"{name}.json"), "w", encoding="utf8"), indent=2)
        print(f"wrote {name} (origin unrecorded)")


if __name__ == "__main__":
    main()
