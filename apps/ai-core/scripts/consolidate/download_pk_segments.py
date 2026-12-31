"""Download SBP segment statistics (public PDFs) with provenance. Never overwrites an existing file.

Usage: python -I download_pk_segments.py <raw_dir> <provenance_dir>
"""
import datetime as dt
import hashlib
import json
import os
import sys
import urllib.request

RAW, PROV = sys.argv[1], sys.argv[2]
SID = "sbp_segment_statistics"
FILES = [
    ("QC-_Jun-26.pdf", "https://www.sbp.org.pk/assets/document/QC-_Jun-26.pdf",
     "Quarterly Compendium: Statistics of the Banking System, June 2026 (segment-wise advances, NPLs, infection ratios)"),
    ("sme_qFR_June_2026.pdf", "https://www.sbp.org.pk/assets/document/publications/sme_qFR_June_2026.pdf",
     "SME Finance Review, quarter ending June 2026 (SME financing, borrowers, NPLs)"),
]
folder = os.path.join(RAW, SID)
os.makedirs(folder, exist_ok=True)
ppath = os.path.join(PROV, f"{SID}.json")
rec = json.load(open(ppath, encoding="utf8")) if os.path.exists(ppath) else {
    "source_id": SID, "publisher": "State Bank of Pakistan", "landing_page": "https://www.sbp.org.pk/",
    "licence_as_stated": "SBP website terms; publicly released aggregate statistics. Cite SBP as the source.",
    "raw_folder": os.path.join("raw", SID), "files": []}
done = {f["file"] for f in rec["files"]}
for name, url, desc in FILES:
    dest = os.path.join(folder, name)
    if os.path.exists(dest) or name in done:
        print("[skip] exists", name)
        continue
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research data collection)"})
    with urllib.request.urlopen(req, timeout=120) as r:
        body, status, headers = r.read(), r.status, dict(r.headers)
    if not body.startswith(b"%PDF"):
        print("[fail] not a PDF", name, status, headers.get("Content-Type"))
        continue
    with open(dest + ".part", "wb") as fh:
        fh.write(body)
    os.replace(dest + ".part", dest)
    rec["files"].append({"file": name, "url": url, "description": desc,
                         "retrieved_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                         "http_status": status, "content_type": headers.get("Content-Type"),
                         "last_modified": headers.get("Last-Modified"), "bytes": len(body),
                         "sha256": hashlib.sha256(body).hexdigest()})
    print("[ok]", name, len(body))
with open(ppath + ".part", "w", encoding="utf8") as fh:
    json.dump(rec, fh, indent=1)
os.replace(ppath + ".part", ppath)
