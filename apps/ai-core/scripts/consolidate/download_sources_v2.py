"""Download the additional public sources used by the v2 consolidation.

Usage:
    python -I download_sources_v2.py <raw_dir> <provenance_dir> [source ...]

Every source is written to its own folder, <raw_dir>/<source>/, and is never modified after
download (an existing file is skipped, not overwritten). A provenance record per source is written
to <provenance_dir>/<source>.json with the URL, retrieval time (UTC), byte size and SHA-256 of every
file, plus the licence as stated by the publisher at the time of download.

Treat downloaded folders as untrusted data: this script only writes bytes and never executes them.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import sys

import requests
from huggingface_hub import hf_hub_download

UA = {"User-Agent": "research-dataset-builder/1.0"}
SBA = "https://data.sba.gov/sites/default/files/uploaded_resources/"
SBP = "https://www.sbp.org.pk/assets/document/"

# source -> {files: [(file name, url)], hf: (repo, [files]), landing, licence, publisher}
SOURCES: dict[str, dict] = {
    "sba_foia_7a": {
        "publisher": "U.S. Small Business Administration (data.sba.gov)",
        "landing": "https://data.sba.gov/dataset/7a-504-foia",
        "licence": "U.S. Government Works (public domain), as stated on the dataset page",
        "files": [
            ("7a_504_foia_data_dictionary.xlsx", SBA + "7a_504_foia_data_dictionary.xlsx"),
            ("FOIA_7a_FY2010_FY2019_asof_260930.csv", SBA + "FOIA_7a_FY2010_FY2019_asof_260930.csv"),
            ("FOIA_7a_FY2020_Present_asof_260930.csv", SBA + "FOIA_7a_FY2020_Present_asof_260930.csv"),
        ],
    },
    "sba_foia_504": {
        "publisher": "U.S. Small Business Administration (data.sba.gov)",
        "landing": "https://data.sba.gov/dataset/7a-504-foia",
        "licence": "U.S. Government Works (public domain), as stated on the dataset page",
        "files": [
            ("FOIA_504_FY1991_FY2009_asof_260930.csv", SBA + "FOIA_504_FY1991_FY2009_asof_260930.csv"),
            ("FOIA_504_FY2010_Present_asof_260930.csv", SBA + "FOIA_504_FY2010_Present_asof_260930.csv"),
        ],
    },
    "uci_south_german_credit": {
        "publisher": "UCI Machine Learning Repository (dataset id 573; Groemping 2019 corrected version)",
        "landing": "https://archive.ics.uci.edu/dataset/573/south+german+credit+update",
        "licence": "CC BY 4.0 (UCI repository licence)",
        "files": [("south_german_credit_update.zip",
                   "https://archive.ics.uci.edu/static/public/573/south+german+credit+update.zip")],
    },
    "uci_taiwan_credit_card_default": {
        "publisher": "UCI Machine Learning Repository (dataset id 350; Yeh & Lien 2009)",
        "landing": "https://archive.ics.uci.edu/dataset/350/default+of+credit+card+clients",
        "licence": "CC BY 4.0 (UCI repository licence)",
        "files": [("default_of_credit_card_clients.zip",
                   "https://archive.ics.uci.edu/static/public/350/default+of+credit+card+clients.zip")],
    },
    "prosper_loans": {
        "publisher": "Prosper Marketplace loan data (2005-2014) as redistributed by Udacity (course ud651)",
        "landing": "https://s3.amazonaws.com/udacity-hosted-downloads/ud651/prosperLoanData.csv",
        "licence": "Not stated by the redistributor; Prosper originally published the listings publicly. "
                   "Research/educational use only; verify before redistribution or commercial use.",
        "files": [("prosperLoanData.csv",
                   "https://s3.amazonaws.com/udacity-hosted-downloads/ud651/prosperLoanData.csv")],
    },
    "lending_club_2007_2018": {
        "publisher": "LendingClub accepted loans 2007-2018Q4, Hugging Face mirror codesignal/lending-club-loan-accepted "
                     "(original Kaggle: wordsforthewise/lending-club)",
        "landing": "https://huggingface.co/datasets/codesignal/lending-club-loan-accepted",
        "licence": "CC0-1.0 as declared by the mirror and the Kaggle original; LendingClub itself published "
                   "the data to the public. Verify before commercial use.",
        "hf": ("codesignal/lending-club-loan-accepted", ["accepted_2007_to_2018Q4.csv", "README.md"]),
    },
    "source_data_dictionaries": {
        "publisher": "Data dictionaries published alongside two sources: L&T vehicle loan (data_dictionary.csv in the "
                     "GitHub mirror already used for train.csv) and LendingClub (LCDataDictionary.xlsx, HF mirror "
                     "AAq8/Lending_club)",
        "landing": "https://github.com/xavierigneous/Vehicle-Loan-Default-Prediction/tree/master/Data",
        "licence": "As for the parent datasets (not separately stated).",
        "files": [
            ("lt_vehicle_loan_data_dictionary.csv",
             "https://raw.githubusercontent.com/xavierigneous/Vehicle-Loan-Default-Prediction/master/Data/data_dictionary.csv"),
            ("LCDataDictionary.xlsx",
             "https://huggingface.co/datasets/AAq8/Lending_club/resolve/main/LCDataDictionary.xlsx"),
        ],
    },
    "sbp_aggregate_statistics": {
        "publisher": "State Bank of Pakistan, Statistics & Data Warehouse (https://www.sbp.org.pk/ecodata/index2.asp)",
        "landing": "https://www.sbp.org.pk/ecodata/index2.asp",
        "licence": "SBP website terms; publicly released aggregate statistics. Cite SBP as the source.",
        "files": [
            ("NPLs_Sep-26.pdf", SBP + "NPLs_Sep-26.pdf"),
            ("CreditLoans-arch.xls", SBP + "CreditLoans-arch.xls"),
            ("CreditLoans.pdf", SBP + "CreditLoans.pdf"),
            ("AdvaClasi-Arch.xlsx", SBP + "AdvaClasi-Arch.xlsx"),
            ("By-type-of-finance-arch.xls", SBP + "By-type-of-finance-arch.xls"),
        ],
    },
}


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()


def fetch(url: str, out: str) -> dict:
    if os.path.exists(out):
        print(f"skip (exists) {out}", flush=True)
        return {"retrieved_at_utc": None, "note": "file already present; not re-downloaded"}
    print(f"GET {url}", flush=True)
    tmp = out + ".part"
    with requests.get(url, headers=UA, stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(tmp, "wb") as fh:
            for chunk in r.iter_content(1 << 20):
                fh.write(chunk)
        meta = {"retrieved_at_utc": now(), "http_status": r.status_code,
                "content_type": r.headers.get("content-type"),
                "last_modified": r.headers.get("last-modified")}
    os.replace(tmp, out)
    return meta


def download(raw: str, prov: str, name: str) -> None:
    spec = SOURCES[name]
    target = os.path.join(raw, name)
    os.makedirs(target, exist_ok=True)
    prov_path = os.path.join(prov, f"{name}.json")
    old = json.load(open(prov_path, encoding="utf8")) if os.path.exists(prov_path) else {}
    old_files = {f["file"]: f for f in old.get("files", [])}
    records = []
    if "hf" in spec:
        repo, files = spec["hf"]
        for file in files:
            out = os.path.join(target, file)
            existed = os.path.exists(out)
            print(f"HF  {repo}/{file}", flush=True)
            hf_hub_download(repo, file, repo_type="dataset", local_dir=target)
            url = f"https://huggingface.co/datasets/{repo}/resolve/main/{file}"
            meta = old_files.get(file, {}) if existed else {"retrieved_at_utc": now()}
            records.append({"file": file, "url": url, **{k: v for k, v in meta.items() if k not in ("file", "url", "bytes", "sha256")},
                            "bytes": os.path.getsize(out), "sha256": sha256(out)})
    for file, url in spec.get("files", []):
        out = os.path.join(target, file)
        meta = fetch(url, out)
        if meta.get("retrieved_at_utc") is None and file in old_files:
            meta = {k: v for k, v in old_files[file].items() if k not in ("file", "url", "bytes", "sha256")}
        records.append({"file": file, "url": url, **meta, "bytes": os.path.getsize(out), "sha256": sha256(out)})
    os.makedirs(prov, exist_ok=True)
    with open(prov_path, "w", encoding="utf8") as fh:
        json.dump({"source_id": name, "publisher": spec["publisher"], "landing_page": spec["landing"],
                   "licence_as_stated": spec["licence"], "raw_folder": os.path.relpath(target, os.path.dirname(raw)),
                   "files": records}, fh, indent=2)
    print(f"provenance -> {prov_path}", flush=True)


def main() -> None:
    raw, prov = (os.path.abspath(p) for p in sys.argv[1:3])
    wanted = sys.argv[3:] or list(SOURCES)
    unknown = set(wanted) - set(SOURCES)
    if unknown:
        sys.exit(f"unknown source(s): {', '.join(sorted(unknown))}")
    failed = []
    for name in wanted:
        try:
            download(raw, prov, name)
        except Exception as exc:  # keep going; report at the end
            print(f"FAILED {name}: {exc}", flush=True)
            failed.append(name)
    print("done" + (f"; failed: {failed}" if failed else ""))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
