"""Federated learning experiments on natural institution partitions.

Usage:  python -I scripts/federated/run_fl.py OUT_DIR TASK [TASK ...]
Tasks:  bnpl car_loan home_loan sme_lending (deployable features, data/model_ready)
        pk_credit_access pk_cod_nonpayment pk_order_failure (research features, data/model_ready_pk)

Each task is split into clients by a column that marks a real institution boundary in the source (state/region of the
lender or applicant, Pakistani province, merchant category), never at random, so the clients are non-IID as real
institutions would be. Compared on the same held-out test split used by the centralised GalliosStack:

  centralised_lr / centralised_gbdt   pooled data (upper bound; the GBDT is the same code with one client)
  local_gbdt                          each institution alone (what it gets without federation)
  fedavg_lr, fedprox_lr               FedAvg (McMahan et al. 2017), FedProx (Li et al. 2020)
  dp_fedavg_lr_z*                     client-level DP-FedAvg, epsilon from the RDP accountant
  fed_gbdt                            federated histogram GBDT under secure aggregation (lossless vs centralised_gbdt)

Writes OUT/fl_<task>.json, OUT/rounds/<task>_<algo>.jsonl, OUT/fl_registry.json, and for the four products the servable
bundle app/models/federated/<use_case>_fed_gbdt.joblib.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
REPO = os.path.abspath(os.path.join(ROOT, "..", ".."))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "scripts", "model_v2"))

from app.federated.core import FederatedModel, FedHistGBDT, FedLogistic, FedPreprocessor, make_clients  # noqa: E402
from app.federated.ledger import RoundLog  # noqa: E402
from metrics_v3 import delong, ece  # noqa: E402

CENSUS = {  # US Census Bureau regions
    "Northeast": "CT ME MA NH RI VT NJ NY PA",
    "Midwest": "IL IN MI OH WI IA KS MN MO NE ND SD",
    "South": "DE DC FL GA MD NC SC VA WV AL KY MS TN AR LA OK TX",
    "West": "AZ CO ID MT NV NM UT WY AK CA HI OR WA",
}
STATE_REGION = {s: r for r, ss in CENSUS.items() for s in ss.split()}


def top_k(col: str, k: int):
    def f(df):
        s = df[col].astype(str)
        keep = s.value_counts().index[:k]
        return s.where(s.isin(keep), "other")
    return f


def census(col: str):
    return lambda df: df[col].astype(str).str.upper().map(STATE_REGION)


TASKS = {
    "bnpl": ("model_ready", "deployable", "hc__REGION_RATING_CLIENT_W_CITY",
             lambda df: "region_rating_" + df["hc__REGION_RATING_CLIENT_W_CITY"].astype("Int64").astype(str), "Home Credit region rating (1-3)"),
    "car_loan": ("model_ready", "deployable", "lt__State_ID", top_k("lt__State_ID", 7), "L&T state of the branch (top 7 + other)"),
    "home_loan": ("model_ready", "deployable", "addr_state", census("addr_state"), "US census region of the borrower"),
    "sme_lending": ("model_ready", "deployable", "project_state", census("project_state"), "US census region of the project"),
    "pk_credit_access": ("model_ready_pk", "research", "province", lambda df: df["province"].astype(str), "HIES province"),
    "pk_cod_nonpayment": ("model_ready_pk", "research", "main_category", top_k("main_category", 5), "merchant category (top 5 + other)"),
    "pk_order_failure": ("model_ready_pk", "research", "main_category", top_k("main_category", 5), "merchant category (top 5 + other)"),
}
PRODUCTS = {"bnpl", "car_loan", "home_loan", "sme_lending"}


def evaluate(y, p):
    auc, var = delong(y, p)
    return {"roc_auc": round(float(auc), 4), "auc_ci95": [round(float(auc - 1.96 * np.sqrt(var)), 4), round(float(auc + 1.96 * np.sqrt(var)), 4)],
            "gini": round(float(2 * auc - 1), 4), "brier": round(float(np.mean((p - y) ** 2)), 4), "ece": round(float(ece(y, p)), 4)}


def client_auc(y, p, names, which):
    out = {}
    for c in which:
        m = (names == c) & ~np.isnan(p)
        out[c] = round(float(roc_auc_score(y[m], p[m])), 4) if m.sum() > 20 and 0 < y[m].mean() < 1 else None
    return out


def run(task: str, out: str) -> dict:
    t0 = time.time()
    folder, fset, pcol, partition, pdesc = TASKS[task]
    meta = json.load(open(os.path.join(REPO, "data", folder, "feature_sets.json")))[task]
    feats = meta[f"{fset}_features"]
    cats = set(meta.get(f"{fset}_categorical", []))
    path = os.path.join(REPO, "data", folder, meta["file"])
    cols = list(dict.fromkeys(feats + [pcol, "target_default", "split"]))
    df = pd.read_csv(path, usecols=cols, low_memory=False, dtype={c: str for c in cats | ({pcol} if pcol in cats else set())})
    df["_client"] = partition(df)
    df = df[df["_client"].notna() & (df["_client"] != "<NA>")].reset_index(drop=True)
    tr, te = df[df.split == "train"].reset_index(drop=True), df[df.split == "test"].reset_index(drop=True)
    clients = make_clients(tr, feats, lambda d: d["_client"])
    names = [c.name for c in clients]
    print(f"{task}: {len(tr)} train / {len(te)} test, {len(clients)} clients: " +
          ", ".join(f"{c.name}={c.n} ({c.y.mean():.1%})" for c in clients), flush=True)

    prep = FedPreprocessor().fit(clients, feats, tag=f"{task}|prep")
    y_te, cl_te = te["target_default"].to_numpy(float), te["_client"].astype(str).to_numpy()
    Xl_te, Xb_te = prep.lr_matrix(te[feats]), prep.bin_matrix(te[feats])
    lr_mats = [(prep.lr_matrix(c.X), c.y, c.val_mask) for c in clients]
    bin_mats = [(prep.bin_matrix(c.X), c.y, c.val_mask) for c in clients]
    res = {"task": task, "feature_set": fset, "features": feats, "partition": pdesc, "data_file": meta["file"],
           "data_sha256": meta.get("sha256"), "test_rows": int(len(te)), "test_default_rate": round(float(y_te.mean()), 4),
           "clients": [{"name": c.name, "n_train": c.n, "default_rate": round(float(c.y.mean()), 4),
                        "n_test": int((cl_te == c.name).sum())} for c in clients],
           "models": {}, "rounds": {}, "per_client_test_auc": {}}
    preds = {}
    os.makedirs(os.path.join(out, "rounds"), exist_ok=True)

    # centralised logistic regression (pooled, exact optimum)
    Xp = np.concatenate([m[0] for m in lr_mats])
    yp = np.concatenate([m[1] for m in lr_mats])
    lr = LogisticRegression(C=1.0, max_iter=2000).fit(Xp, yp)
    preds["centralised_lr"] = lr.predict_proba(Xl_te)[:, 1]

    for algo, kw in [("fedavg_lr", {"algorithm": "fedavg"}), ("fedprox_lr", {"algorithm": "fedprox"}),
                     ("dp_fedavg_lr_z0.5", {"algorithm": "dp_fedavg", "noise_multiplier": 0.5}),
                     ("dp_fedavg_lr_z1", {"algorithm": "dp_fedavg", "noise_multiplier": 1.0}),
                     ("dp_fedavg_lr_z2", {"algorithm": "dp_fedavg", "noise_multiplier": 2.0}),
                     ("dp_fedavg_lr_z5", {"algorithm": "dp_fedavg", "noise_multiplier": 5.0})]:
        log = RoundLog(task, algo)
        m = FedLogistic(**kw).fit(lr_mats, log)
        preds[algo] = m.predict_matrix(Xl_te)
        res["rounds"][algo] = {"rounds": len(log.records), "root": log.root, "chain_ok": log.verify(),
                               "final_val_logloss": round(m.history[-1]["val_logloss"], 5)}
        if m.epsilon is not None:
            res["rounds"][algo]["epsilon_client_level_delta1e-5"] = round(m.epsilon, 2)
        log.write(os.path.join(out, "rounds", f"{task}_{algo}.jsonl"))
        print(f"  {algo}: AUC {roc_auc_score(y_te, preds[algo]):.4f}", flush=True)

    # centralised GBDT: same algorithm and bin edges, one pooled client, plain sums
    pooled = [(np.concatenate([m[0] for m in bin_mats]), np.concatenate([m[1] for m in bin_mats]), np.concatenate([m[2] for m in bin_mats]))]
    cg = FedHistGBDT(secure=False).fit(pooled)
    preds["centralised_gbdt"] = cg.predict_bins(Xb_te)
    print(f"  centralised_gbdt: AUC {roc_auc_score(y_te, preds['centralised_gbdt']):.4f} ({cg.best_iteration} trees)", flush=True)

    log = RoundLog(task, "fed_gbdt")
    fg = FedHistGBDT(secure=True).fit(bin_mats, log, tag=f"{task}|gbdt")
    preds["fed_gbdt"] = fg.predict_bins(Xb_te)
    res["rounds"]["fed_gbdt"] = {"rounds": len(log.records), "root": log.root, "chain_ok": log.verify(),
                                 "trees": fg.best_iteration, "final_val_logloss": round(fg.history[fg.best_iteration - 1]["val_logloss"], 5)}
    log.write(os.path.join(out, "rounds", f"{task}_fed_gbdt.jsonl"))
    res["lossless_check"] = {"max_abs_pd_diff_fed_vs_centralised": float(np.max(np.abs(preds["fed_gbdt"] - preds["centralised_gbdt"]))),
                             "trees_fed": fg.best_iteration, "trees_centralised": cg.best_iteration}
    print(f"  fed_gbdt: AUC {roc_auc_score(y_te, preds['fed_gbdt']):.4f} ({fg.best_iteration} trees), "
          f"max |PD fed - central| = {res['lossless_check']['max_abs_pd_diff_fed_vs_centralised']:.2e}", flush=True)

    # each institution alone: own test rows and the global test set
    local_own = np.full(len(y_te), np.nan)
    res["local_only"] = {}
    for c, bm in zip(clients, bin_mats):
        if bm[1][~bm[2]].sum() < 20:
            continue
        lg = FedHistGBDT(secure=False).fit([bm])
        p_all = lg.predict_bins(Xb_te)
        own = cl_te == c.name
        local_own[own] = p_all[own]
        res["local_only"][c.name] = {"global_test_auc": round(float(roc_auc_score(y_te, p_all)), 4), "trees": lg.best_iteration}
    ok = ~np.isnan(local_own)
    preds["local_gbdt"] = local_own

    for k, p in preds.items():
        mask = ok if k == "local_gbdt" else np.ones(len(y_te), bool)
        res["models"][k] = evaluate(y_te[mask], p[mask]) | ({"note": "each test row scored by its own institution's local model"} if k == "local_gbdt" else {})
        res["per_client_test_auc"][k] = client_auc(y_te, p, cl_te, names)
    res["models"]["fed_gbdt"]["vs_centralised_gbdt_delong"] = dict(zip(("diff", "p"), delong(y_te, preds["fed_gbdt"], preds["centralised_gbdt"])))
    res["models"]["fed_gbdt"]["vs_local_gbdt_delong"] = dict(zip(("diff", "p"), delong(y_te[ok], preds["fed_gbdt"][ok], local_own[ok])))
    gains = {c: (res["per_client_test_auc"]["fed_gbdt"][c] - res["per_client_test_auc"]["local_gbdt"][c])
             for c in names if res["per_client_test_auc"]["fed_gbdt"][c] is not None and res["per_client_test_auc"]["local_gbdt"].get(c) is not None}
    res["federation_gain_auc"] = {"per_client": {c: round(g, 4) for c, g in gains.items()},
                                  "mean": round(float(np.mean(list(gains.values()))), 4) if gains else None,
                                  "clients_better_off": int(sum(g > 0 for g in gains.values())), "clients": len(gains)}

    # the centralised stack on the same test split, when available
    npz = os.path.join(ROOT, "models_v3" if task in PRODUCTS else "models_pk", f"pred_{task}_{fset}.npz")
    if os.path.exists(npz):
        z = np.load(npz, allow_pickle=True)
        if len(z["y"]) == len(y_te) and np.array_equal(z["y"].astype(float), y_te):
            res["models"]["galliosstack_centralised"] = evaluate(y_te, z["stack"])
            res["models"]["fed_gbdt"]["vs_stack_delong"] = dict(zip(("diff", "p"), delong(y_te, preds["fed_gbdt"], z["stack"])))
        else:
            res["stack_note"] = "stack predictions cover a different row set (partition column missing for some rows); not compared"

    np.savez_compressed(os.path.join(out, f"pred_fl_{task}.npz"), y=y_te, client=cl_te, **{k: v for k, v in preds.items()})

    imp = fg.gain_importance()
    res["fed_gbdt_split_share"] = {n: round(float(v), 4) for n, v in sorted(zip(prep.bin_names(), imp), key=lambda x: -x[1]) if v > 0}

    if task in PRODUCTS:
        bundle_dir = os.path.join(ROOT, "app", "models", "federated")
        os.makedirs(bundle_dir, exist_ok=True)
        fm = FederatedModel(prep, fg, feats, info={"task": task, "algorithm": "federated_hist_gbdt+secure_aggregation",
                                                   "clients": [c["name"] for c in res["clients"]], "rounds_root": res["rounds"]["fed_gbdt"]["root"],
                                                   "test_roc_auc": res["models"]["fed_gbdt"]["roc_auc"], "data_sha256": meta.get("sha256")})
        bpath = os.path.join(bundle_dir, f"{task}_fed_gbdt.joblib")
        joblib.dump(fm, bpath)
        res["bundle"] = {"path": os.path.relpath(bpath, REPO).replace("\\", "/"),
                         "sha256": hashlib.sha256(open(bpath, "rb").read()).hexdigest()}
    res["seconds"] = round(time.time() - t0, 1)
    json.dump(res, open(os.path.join(out, f"fl_{task}.json"), "w"), indent=2, default=float)
    print(f"  done in {res['seconds']}s", flush=True)
    return res


def write_registry(out: str) -> None:
    entries = []
    for task in TASKS:
        f = os.path.join(out, f"fl_{task}.json")
        if not os.path.exists(f):
            continue
        r = json.load(open(f))
        entries.append({"task": task, "use_case": task if task in PRODUCTS else None, "algorithm": "federated_hist_gbdt",
                        "secure_aggregation": True, "clients": len(r["clients"]), "client_names": [c["name"] for c in r["clients"]],
                        "partition": r["partition"], "rounds": r["rounds"]["fed_gbdt"]["rounds"],
                        "rounds_merkle_root": r["rounds"]["fed_gbdt"]["root"], "round_chain_verified": r["rounds"]["fed_gbdt"]["chain_ok"],
                        "test_roc_auc": r["models"]["fed_gbdt"]["roc_auc"], "centralised_gbdt_roc_auc": r["models"]["centralised_gbdt"]["roc_auc"],
                        "artifact_sha256": (r.get("bundle") or {}).get("sha256"), "training_data_sha256": r.get("data_sha256")})
    json.dump({"registry_version": 1, "models": entries}, open(os.path.join(out, "fl_registry.json"), "w"), indent=2)
    if any(e["use_case"] for e in entries):
        json.dump({"registry_version": 1, "models": [e for e in entries if e["use_case"]]},
                  open(os.path.join(ROOT, "app", "models", "federated", "fl_registry.json"), "w"), indent=2)


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for task in sys.argv[2:]:
        run(task, out)
        write_registry(out)
