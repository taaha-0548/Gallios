"""Download the public sources used to build the Gallios training datasets.

Usage:
    python download_sources.py <raw_dir> [source ...]

Each source is written to its own folder, <raw_dir>/<source>/. Treat the folder as untrusted data.
"""
from __future__ import annotations

import os
import sys
import urllib.request
import zipfile

from huggingface_hub import hf_hub_download

HOME_CREDIT_TABLES = {
    "application_train_dated": 1, "bureau": 1, "bureau_balance": 2, "credit_card_balance": 2,
    "installments_payments": 2, "POS_CASH_balance": 2, "previous_application": 2,
}

# Hugging Face dataset mirrors: source -> (repository, files)
HUGGING_FACE = {
    "home_credit": ("mohameddhameem/home-credit-default-risk",
                    [f"{t}/train-{i:05d}-of-{n:05d}.parquet" for t, n in HOME_CREDIT_TABLES.items() for i in range(n)]),
    "sba_national": ("MaddRaf/SBAnational", ["SBAnational.csv"]),
    "lending_club": ("zafar0171/loan_default_dataset", ["loan_data_2007_2014.csv"]),
    "pk_ecommerce": ("sajeelkazmi/PakistanBiggestEcommerceDatasetCleaned",
                     ["Pakistan Biggest Ecommerce Analysis-Ready Dataset.csv"]),
}

# Direct downloads: source -> [(file name, URL)]
DIRECT = {
    "lt_vehicle_loan": [("train.csv", "https://raw.githubusercontent.com/xavierigneous/"
                                      "Vehicle-Loan-Default-Prediction/HEAD/Data/train.csv")],
    "pbs_hies_2024_25": [("hies_2024_25_stata.zip",
                          "https://www.pbs.gov.pk/wp-content/uploads/2020/07/Stata-data-1.zip")],
}


def download_hugging_face(raw: str, name: str) -> None:
    repo, files = HUGGING_FACE[name]
    target = os.path.join(raw, name)
    os.makedirs(target, exist_ok=True)
    for file in files:
        print(f"HF  {repo}/{file}", flush=True)
        hf_hub_download(repo, file, repo_type="dataset", local_dir=target)


def download_direct(raw: str, name: str) -> None:
    target = os.path.join(raw, name)
    os.makedirs(target, exist_ok=True)
    for file, url in DIRECT[name]:
        out = os.path.join(target, file)
        if os.path.exists(out):
            continue
        print(f"GET {url}", flush=True)
        request = urllib.request.Request(url, headers={"User-Agent": "dataset-builder"})
        with urllib.request.urlopen(request) as response, open(out, "wb") as fh:
            fh.write(response.read())
        if file.endswith(".zip"):
            with zipfile.ZipFile(out) as archive:
                archive.extractall(target)


def main() -> None:
    raw = os.path.abspath(sys.argv[1])
    wanted = set(sys.argv[2:]) or set(HUGGING_FACE) | set(DIRECT)
    unknown = wanted - set(HUGGING_FACE) - set(DIRECT)
    if unknown:
        sys.exit(f"unknown source(s): {', '.join(sorted(unknown))}")
    for name in sorted(wanted):
        (download_hugging_face if name in HUGGING_FACE else download_direct)(raw, name)
    print("done")


if __name__ == "__main__":
    main()
