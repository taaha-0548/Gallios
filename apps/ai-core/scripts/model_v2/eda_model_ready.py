"""Exploratory data analysis of the four model-ready datasets (training split only, so the test split stays unseen).

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/eda_model_ready.py data/model_ready docs/model_report_v3

Writes figures (PDF + PNG) to <out>/figures and LaTeX tables and macros to <out>/tables:
  class balance, missingness, univariate AUC and information value (IV) of every feature,
  default rate by decile / category for the deployable features, Spearman correlation of deployable features.
"""
from __future__ import annotations

import json
import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.metrics import roc_auc_score  # noqa: E402

DATA, OUT = sys.argv[1:3]
FIG, TAB = os.path.join(OUT, "figures"), os.path.join(OUT, "tables")
os.makedirs(FIG, exist_ok=True)
os.makedirs(TAB, exist_ok=True)
META = json.load(open(os.path.join(DATA, "feature_sets.json")))
UC_NAME = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME lending"}
SRC_NAME = {"bnpl": "Home Credit", "car_loan": "L\\&T Vehicle Loan", "home_loan": "LendingClub (home)",
            "sme_lending": "SBA 7(a) FY2010--16"}
BLUE, ORANGE, GREY, INK = "#2a6fdb", "#e07b39", "#9aa3ad", "#1f2933"
plt.rcParams.update({"font.size": 8, "axes.titlesize": 8.5, "axes.labelsize": 8, "font.family": "serif",
                     "axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": "#55606b",
                     "axes.grid": True, "grid.color": "#e4e7eb", "grid.linewidth": 0.6, "axes.axisbelow": True,
                     "legend.frameon": False, "savefig.bbox": "tight", "savefig.dpi": 200})


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"{name}.{ext}"))
    plt.close(fig)


def tex(s):
    return str(s).replace("\\", "\\textbackslash{}").replace("_", "\\_").replace("&", "\\&").replace("%", "\\%").replace("#", "\\#")


def iv_auc(x: pd.Series, y: np.ndarray):
    """Univariate AUC (oriented, >= 0.5; categories scored by their default rate) and information value (IV)
    on deciles / categories, missing values forming their own bin. Categorical AUC is optimistic (in-sample rates)."""
    if not pd.api.types.is_numeric_dtype(x):
        bins = x.fillna("missing").astype(str)
        top = bins.value_counts().index[:20]
        bins = bins.where(bins.isin(top), "other")
        rate = pd.Series(y).groupby(bins.to_numpy()).mean()
        score = bins.map(rate).to_numpy()
    else:
        v = pd.to_numeric(x, errors="coerce")
        q = v.rank(method="average", pct=True)
        bins = pd.Series(np.where(v.isna(), -1, np.minimum((q * 10).fillna(0).astype(int), 9)), index=x.index)
        score = v.to_numpy()
    ok = ~pd.isna(score)
    try:  # numeric: AUC over observed values (missingness enters the IV through its own bin)
        auc = roc_auc_score(y[ok], score[ok].astype(float))
    except ValueError:
        auc = 0.5
    auc = max(auc, 1 - auc)
    g = pd.DataFrame({"b": np.asarray(bins), "y": y}).groupby("b")["y"].agg(["sum", "count"])
    bad, good = g["sum"] + 0.5, g["count"] - g["sum"] + 0.5
    pb, pg = bad / bad.sum(), good / good.sum()
    iv = float(((pg - pb) * np.log(pg / pb)).sum())
    return float(auc), iv


def main():
    summary, uni_all = {}, {}
    fig_bal, ax_bal = plt.subplots(figsize=(3.4, 1.9))
    for k, (uc, m) in enumerate(META.items()):
        feats = m["research_features"] + [f for f in m["deployable_features"] if f not in m["research_features"]]
        df = pd.read_csv(os.path.join(DATA, m["file"]), usecols=feats + ["target_default", "split"], low_memory=False,
                     dtype={c: str for c in m["research_categorical"] + m["deployable_categorical"] if c in feats})
        df = df[df["split"] == "train"].reset_index(drop=True)
        y = df["target_default"].to_numpy().astype(int)
        summary[uc] = {"rows_train": len(df), "default_rate": float(y.mean()), "n_research": len(m["research_features"]),
                       "n_deployable": len(m["deployable_features"]),
                       "mean_fill_research": float(np.mean([df[c].notna().mean() for c in m["research_features"]])),
                       "mean_fill_deployable": float(np.mean([df[c].notna().mean() for c in m["deployable_features"]]))}
        ax_bal.barh(k, y.mean() * 100, color=ORANGE, height=0.55)
        ax_bal.barh(k, 100 - y.mean() * 100, left=y.mean() * 100, color="#dbe4ee", height=0.55)
        ax_bal.text(y.mean() * 100 + 1.5, k, f"{y.mean() * 100:.1f}% default", va="center", fontsize=7, color=INK)

        rows = []
        for c in feats:
            auc, iv = iv_auc(df[c], y)
            rows.append({"feature": c, "deployable": c in m["deployable_features"], "fill": float(df[c].notna().mean()),
                         "auc": auc, "iv": iv})
        uni = pd.DataFrame(rows).sort_values("auc", ascending=False)
        uni_all[uc] = uni
        uni.to_csv(os.path.join(TAB, f"univariate_{uc}.csv"), index=False)

        # top-15 univariate AUC (research), deployable features highlighted
        top = uni[uni["feature"].isin(m["research_features"])].head(15).iloc[::-1]  # research features only (no d_ copies)
        fig, ax = plt.subplots(figsize=(3.4, 3.0))
        ax.barh(range(len(top)), top["auc"] - 0.5, left=0.5, color=BLUE, height=0.65)
        ax.set_yticks(range(len(top)), [c.replace("hc__", "").replace("lt__", "").replace("lc__", "")[:28] for c in top["feature"]], fontsize=6.5)
        ax.set_xlabel("Univariate AUC (training split)")
        ax.set_xlim(0.5, max(0.75, top["auc"].max() + 0.02))
        ax.set_title(f"{UC_NAME[uc]}: strongest single features")
        save(fig, f"fig_univariate_{uc}")

        # default rate by decile / category of each deployable feature (small multiples)
        dep = m["deployable_features"]
        ncol = 3
        nrow = int(np.ceil(len(dep) / ncol))
        fig, axes = plt.subplots(nrow, ncol, figsize=(7.0, 1.55 * nrow), squeeze=False)
        base = y.mean() * 100
        for i, c in enumerate(dep):
            ax = axes[i // ncol][i % ncol]
            x = df[c]
            if not pd.api.types.is_numeric_dtype(x):
                vc = x.fillna("missing").value_counts()
                cats = vc.index[:6]
                r = [y[(x.fillna("missing") == v).to_numpy()].mean() * 100 for v in cats]
                ax.bar(range(len(cats)), r, color=BLUE, width=0.6)
                ax.set_xticks(range(len(cats)), [str(v).replace("_", " ")[:14] for v in cats], fontsize=6, rotation=20)
            else:
                v = pd.to_numeric(x, errors="coerce")
                ok = v.notna().to_numpy()
                if v.nunique() <= 12 or v[ok].quantile(0.8) == v[ok].min():
                    # counts / flags: group by value, the top 1% pooled into the last group
                    cap = max(v[ok].quantile(0.99), v[ok].min() + 1)
                    codes = v[ok].clip(upper=cap).round().to_numpy()
                else:
                    codes = pd.qcut(v[ok], 10, duplicates="drop").cat.codes.to_numpy()
                r = pd.Series(y[ok]).groupby(codes).mean() * 100
                mid = v[ok].groupby(codes).median()
                ax.plot(range(len(r)), r.to_numpy(), marker="o", ms=3, lw=1.5, color=BLUE)
                ax.set_xticks(range(len(r)), [f"{m_:.0f}" if abs(m_) >= 100 else f"{m_:.2g}" for m_ in mid], fontsize=5.5, rotation=45)
                if (~ok).any() and (~ok).sum() > 100:
                    ax.axhline(y[~ok].mean() * 100, color=ORANGE, lw=1, ls=":", label="missing")
                    ax.legend(fontsize=5.5, loc="best")
            ax.axhline(base, color=GREY, lw=0.8, ls="--")
            ax.set_title(c.removeprefix("d_").replace("_", " "), fontsize=7)
            ax.tick_params(axis="y", labelsize=6)
            if i % ncol == 0:
                ax.set_ylabel("default %", fontsize=6.5)
        for j in range(len(dep), nrow * ncol):
            axes[j // ncol][j % ncol].axis("off")
        fig.suptitle(f"{UC_NAME[uc]}: default rate by decile (numeric, median shown) or category; dashed = overall rate",
                     fontsize=7.5, y=1.0)
        fig.tight_layout()
        save(fig, f"fig_rates_{uc}")

        # Spearman correlation among numeric deployable features
        num = [c for c in dep if pd.api.types.is_numeric_dtype(df[c])]
        if len(num) >= 2:
            C = df[num].corr(method="spearman").to_numpy()
            fig, ax = plt.subplots(figsize=(0.42 * len(num) + 1.4, 0.42 * len(num) + 0.9))
            im = ax.imshow(C, cmap="RdBu_r", vmin=-1, vmax=1)
            lab = [c.removeprefix("d_").replace("_", " ")[:16] for c in num]
            ax.set_xticks(range(len(num)), lab, rotation=60, ha="right", fontsize=6)
            ax.set_yticks(range(len(num)), lab, fontsize=6)
            ax.grid(False)
            for a in range(len(num)):
                for b in range(len(num)):
                    ax.text(b, a, f"{C[a, b]:.2f}", ha="center", va="center", fontsize=5,
                            color="white" if abs(C[a, b]) > 0.6 else INK)
            fig.colorbar(im, ax=ax, fraction=0.046, pad=0.03).ax.tick_params(labelsize=6)
            ax.set_title(f"{UC_NAME[uc]}: Spearman correlation (deployable)", fontsize=7.5)
            save(fig, f"fig_corr_{uc}")
        print(uc, "done", flush=True)
        del df

    ax_bal.set_yticks(range(len(META)), [f"{UC_NAME[u]}\n({SRC_NAME[u].replace(chr(92), '').replace('--', '–')})" for u in META], fontsize=6.5)
    ax_bal.set_xlim(0, 100)
    ax_bal.set_xlabel("share of training loans (%)")
    ax_bal.invert_yaxis()
    ax_bal.grid(axis="y", visible=False)
    save(fig_bal, "fig_class_balance")

    # LaTeX: dataset summary table and top deployable-feature table
    with open(os.path.join(TAB, "tab_datasets.tex"), "w") as f:
        for uc, m in META.items():
            s = summary[uc]
            f.write(f"{UC_NAME[uc]} & {SRC_NAME[uc]} & {m['currency']} & {m['rows']:,} & {m['rows_train']:,} / {m['rows_test']:,} & "
                    f"{m['default_rate'] * 100:.2f} & {s['n_research']} & {s['n_deployable']} \\\\\n")
    with open(os.path.join(TAB, "tab_univariate_deployable.tex"), "w") as f:
        for uc in META:
            u = uni_all[uc][uni_all[uc]["deployable"]]
            first = True
            for _, r in u.iterrows():
                f.write(f"{UC_NAME[uc] if first else ''} & \\texttt{{{tex(r['feature'].removeprefix('d_'))}}} & "
                        f"{r['fill'] * 100:.1f} & {r['auc']:.3f} & {r['iv']:.3f} \\\\\n")
                first = False
            f.write("\\midrule\n")
    with open(os.path.join(TAB, "tab_univariate_top_research.tex"), "w") as f:
        for uc in META:
            u = uni_all[uc][uni_all[uc]["feature"].isin(META[uc]["research_features"])].head(5)
            first = True
            for _, r in u.iterrows():
                name = r["feature"].replace("hc__", "").replace("lt__", "").replace("lc__", "")
                f.write(f"{UC_NAME[uc] if first else ''} & \\texttt{{{tex(name)}}} & {r['fill'] * 100:.1f} & {r['auc']:.3f} & {r['iv']:.3f} \\\\\n")
                first = False
            f.write("\\midrule\n")
    json.dump(summary, open(os.path.join(TAB, "eda_summary.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
