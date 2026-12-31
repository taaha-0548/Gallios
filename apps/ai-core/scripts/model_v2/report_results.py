"""Turn the experiment outputs (metrics_*.json, pred_*.npz) into report figures, LaTeX tables and macros.

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/report_results.py apps/ai-core/models_v3 docs/model_report_v3
"""
from __future__ import annotations

import json
import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from sklearn.calibration import calibration_curve  # noqa: E402
from sklearn.metrics import precision_recall_curve, roc_curve  # noqa: E402

RES, OUT = sys.argv[1:3]
FIG, TAB = os.path.join(OUT, "figures"), os.path.join(OUT, "tables")
os.makedirs(FIG, exist_ok=True)
os.makedirs(TAB, exist_ok=True)
UCS = ["bnpl", "car_loan", "home_loan", "sme_lending"]
UC = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME lending"}
MODELS = ["logistic", "random_forest", "xgboost", "stacking"]
MN = {"logistic": "LR", "random_forest": "RF", "xgboost": "XGBoost", "stacking": "Stacking", "soft_voting": "Soft voting"}
# fixed categorical order, colour-blind-checked set (blue, orange, green, ink)
COL = {"logistic": "#2a6fdb", "random_forest": "#e07b39", "xgboost": "#2e9e6a", "stacking": "#1f2933"}
STY = {"logistic": "-", "random_forest": "-", "xgboost": "-", "stacking": "--"}
plt.rcParams.update({"font.size": 8, "axes.titlesize": 8.5, "axes.labelsize": 8, "font.family": "serif",
                     "axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": "#55606b",
                     "axes.grid": True, "grid.color": "#e4e7eb", "grid.linewidth": 0.6, "axes.axisbelow": True,
                     "legend.frameon": False, "savefig.bbox": "tight", "savefig.dpi": 200})


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"{name}.{ext}"))
    plt.close(fig)


def tex(s):
    return str(s).replace("_", "\\_").replace("&", "\\&").replace("%", "\\%")


def load(uc, fs):
    m = json.load(open(os.path.join(RES, f"metrics_{uc}_{fs}.json")))
    p = np.load(os.path.join(RES, f"pred_{uc}_{fs}.npz"))
    return m, p


def preds(p):
    d = {n: p["P"][:, j] for j, n in enumerate(p["names"])}
    d["stacking"] = p["stack"]
    return d


def curves(fs):
    fig, axes = plt.subplots(2, 4, figsize=(7.16, 3.6))
    for k, uc in enumerate(UCS):
        m, p = load(uc, fs)
        y, d = p["y"], preds(p)
        a, b = axes[0][k], axes[1][k]
        for n in MODELS:
            fpr, tpr, _ = roc_curve(y, d[n])
            a.plot(fpr, tpr, STY[n], color=COL[n], lw=1.2 if n != "stacking" else 1.4,
                   label=f"{MN[n]} {m['test'][n]['roc_auc']:.3f}")
            pr, rc, _ = precision_recall_curve(y, d[n])
            b.plot(rc, pr, STY[n], color=COL[n], lw=1.2 if n != "stacking" else 1.4)
        a.plot([0, 1], [0, 1], color="#b8c0c8", lw=0.8, ls=":")
        b.axhline(y.mean(), color="#b8c0c8", lw=0.8, ls=":")
        a.set_title(UC[uc])
        a.legend(fontsize=5.6, loc="lower right", handlelength=1.4, title="AUC", title_fontsize=5.6)
        a.set_xlabel("False positive rate", fontsize=7)
        b.set_xlabel("Recall", fontsize=7)
        if k == 0:
            a.set_ylabel("True positive rate")
            b.set_ylabel("Precision")
        for ax in (a, b):
            ax.tick_params(labelsize=6)
            ax.set_xlim(0, 1)
            ax.set_ylim(0, 1.0)
    fig.tight_layout()
    save(fig, f"fig_roc_pr_{fs}")


def calibration(fs):
    fig, axes = plt.subplots(1, 4, figsize=(7.16, 1.95))
    for k, uc in enumerate(UCS):
        m, p = load(uc, fs)
        y, d = p["y"], preds(p)
        ax = axes[k]
        top = 0
        for n in MODELS:
            fp, mp = calibration_curve(y, d[n], n_bins=10, strategy="quantile")
            ax.plot(mp, fp, STY[n], color=COL[n], marker="o", ms=2.5, lw=1.1, label=f"{MN[n]} ECE {m['test'][n]['ece']:.3f}")
            top = max(top, mp.max(), fp.max())
        top = min(1, top * 1.08)
        ax.plot([0, top], [0, top], color="#b8c0c8", lw=0.8, ls=":")
        ax.set_xlim(0, top)
        ax.set_ylim(0, top)
        ax.set_title(UC[uc])
        ax.set_xlabel("Mean predicted PD", fontsize=7)
        if k == 0:
            ax.set_ylabel("Observed default rate", fontsize=7)
        ax.tick_params(labelsize=6)
        ax.legend(fontsize=5.2, loc="upper left", handlelength=1.2)
    fig.tight_layout()
    save(fig, f"fig_calibration_{fs}")


def importance(fs, n_top=10):
    fig, axes = plt.subplots(1, 4, figsize=(7.16, 2.3 if fs == "deployable" else 2.7))
    for k, uc in enumerate(UCS):
        m, _ = load(uc, fs)
        imp = sorted(m["importance"].items(), key=lambda kv: -kv[1]["shap_mean_abs"])[:n_top][::-1]
        ax = axes[k]
        ax.barh(range(len(imp)), [v["shap_mean_abs"] for _, v in imp], color="#2a6fdb", height=0.6)
        ax.set_yticks(range(len(imp)), [f.removeprefix("d_").replace("hc__", "").replace("lt__", "").replace("lc__", "")[:20]
                                        for f, _ in imp], fontsize=5.6)
        ax.set_title(UC[uc])
        ax.set_xlabel("mean |SHAP| (log-odds)", fontsize=6.5)
        ax.tick_params(axis="x", labelsize=6)
        ax.grid(axis="y", visible=False)
    fig.tight_layout()
    save(fig, f"fig_shap_{fs}")


def score_distribution():
    """Scorecard score (300-900) of the deployable stack on the test split, defaulters vs non-defaulters."""
    fig, axes = plt.subplots(1, 4, figsize=(7.16, 1.8))
    for k, uc in enumerate(UCS):
        m, p = load(uc, "deployable")
        y, pd_ = p["y"], np.clip(p["stack"], 1e-6, 1 - 1e-6)
        t = m["test"]["stacking"]["threshold"]
        s = np.clip(560 + 50 / np.log(2) * (np.log((1 - pd_) / pd_) - np.log((1 - t) / t)), 300, 900)
        ax = axes[k]
        bins = np.linspace(300, 900, 41)
        ax.hist(s[y == 0], bins=bins, density=True, color="#2a6fdb", alpha=0.55, label="repaid")
        ax.hist(s[y == 1], bins=bins, density=True, color="#e07b39", alpha=0.55, label="defaulted")
        ax.axvline(560, color="#1f2933", lw=0.8, ls="--")
        ax.axvline(700, color="#1f2933", lw=0.8, ls=":")
        ax.set_title(UC[uc])
        ax.set_xlabel("score", fontsize=7)
        ax.set_yticks([])
        ax.tick_params(labelsize=6)
        if k == 0:
            ax.legend(fontsize=5.8, loc="upper left")
    fig.tight_layout()
    save(fig, "fig_score_distribution")


def tables():
    macros = []
    for fs in ("deployable", "research"):
        with open(os.path.join(TAB, f"tab_test_{fs}.tex"), "w") as f:
            for uc in UCS:
                m, _ = load(uc, fs)
                best = max(MODELS, key=lambda n: m["test"][n]["roc_auc"])
                for i, n in enumerate(MODELS + ["soft_voting"]):
                    e = m["test"][n]
                    auc = f"{e['roc_auc']:.4f}"
                    if n == best:
                        auc = f"\\textbf{{{auc}}}"
                    cv = f"{m['cv'][n]['roc_auc_mean']:.4f}$\\pm${m['cv'][n]['roc_auc_std']:.4f}" if n in m["cv"] else "--"
                    f.write(f"{UC[uc] if i == 0 else ''} & {MN[n]} & {cv} & {auc} & [{e['auc_ci_low']:.3f}, {e['auc_ci_high']:.3f}] & "
                            f"{e['gini']:.3f} & {e['ks']:.3f} & {e['pr_auc']:.3f} & {e['brier']:.4f} & {e['ece']:.4f} \\\\\n")
                f.write("\\midrule\n" if uc != UCS[-1] else "")
        with open(os.path.join(TAB, f"tab_threshold_{fs}.tex"), "w") as f:
            for uc in UCS:
                m, _ = load(uc, fs)
                for i, n in enumerate(MODELS):
                    e = m["test"][n]
                    lead = f"{UC[uc]} ({(1 - m['default_rate_test']) * 100:.1f})" if i == 0 else ""
                    f.write(f"{lead} & {MN[n]} & {e['threshold']:.3f} & {e.get('accuracy_at_max', float('nan')):.3f} & {e['accuracy']:.3f} & {e['balanced_accuracy']:.3f} & "
                            f"{e['precision']:.3f} & {e['recall']:.3f} & {e['specificity']:.3f} & {e['f1']:.3f} \\\\\n")
                f.write("\\midrule\n" if uc != UCS[-1] else "")
        with open(os.path.join(TAB, f"tab_delong_{fs}.tex"), "w") as f:
            for uc in UCS:
                m, _ = load(uc, fs)
                d = m["delong_stack_vs_base"]
                meta = m["meta_coefficients"]
                short = {"bnpl": "BNPL", "car_loan": "Car", "home_loan": "Home", "sme_lending": "SME"}[uc]  # narrow table
                f.write(f"{short} & " + " & ".join(
                    f"{d[n]['auc_diff']:+.4f} ({fmt_p(d[n]['p_value'])})" for n in ["logistic", "random_forest", "xgboost"]) +
                    " & " + " & ".join(f"{meta[k]:.2f}" if k in meta else "--" for k in ["logistic", "random_forest", "xgboost"]) + " \\\\\n")
        for uc in UCS:
            m, _ = load(uc, fs)
            key = "Dep" if fs == "deployable" else "Res"
            u = {"bnpl": "Bnpl", "car_loan": "Car", "home_loan": "Home", "sme_lending": "Sme"}[uc]
            for n in MODELS:
                macros.append(f"\\newcommand{{\\auc{key}{u}{MN[n].replace(' ', '')}}}{{{m['test'][n]['roc_auc']:.3f}}}")
            macros.append(f"\\newcommand{{\\gini{key}{u}}}{{{m['test']['stacking']['gini']:.3f}}}")
            macros.append(f"\\newcommand{{\\ks{key}{u}}}{{{m['test']['stacking']['ks']:.3f}}}")
            macros.append(f"\\newcommand{{\\nfeat{key}{u}}}{{{m['n_features']}}}")
            if "out_of_time" in m:
                o = m["out_of_time"]
                with open(os.path.join(TAB, f"oot_{uc}.json"), "w") as g:
                    json.dump(o, g, indent=1)
                for n in MODELS:
                    macros.append(f"\\newcommand{{\\oot{u}{MN[n].replace(' ', '')}}}{{{o['roc_auc'][n]:.3f}}}")
                macros.append(f"\\newcommand{{\\ootRows{u}}}{{{o['rows_test']:,}}}")
            if fs == "deployable":
                macros.append(f"\\newcommand{{\\ood{u}}}{{{m.get('ood_test_flag_rate', 0) * 100:.1f}}}")
                macros.append(f"\\newcommand{{\\thr{u}}}{{{m['test']['stacking']['threshold']:.3f}}}")
    with open(os.path.join(TAB, "tab_oot.tex"), "w") as f:
        for uc in ("home_loan", "sme_lending"):
            m, _ = load(uc, "research")
            o = m["out_of_time"]
            f.write(f"{UC[uc]} & {o['train'].replace('_', ' ').replace('<', '$<$')} & {o['test'].replace('_', ' ')} & {o['rows_test']:,} & "
                    f"{o['default_rate_test'] * 100:.1f} & " + " & ".join(f"{o['roc_auc'][n]:.3f}" for n in MODELS) +
                    f" & {m['test']['stacking']['roc_auc']:.3f} \\\\\n")
    with open(os.path.join(TAB, "tab_tuned.tex"), "w") as f:
        for uc in UCS:
            for fs in ("deployable", "research"):
                m, _ = load(uc, fs)
                t = m["tuned"]
                x = t["xgboost"]
                f.write(f"{UC[uc] if fs == 'deployable' else ''} & {fs} & C={t['logistic']['C']} & "
                        f"leaf={t['random_forest'].get('min_samples_leaf')}, feat={t['random_forest'].get('max_features', 'sqrt')} & "
                        f"depth={x['max_depth']}, mcw={x['min_child_weight']}, $\\eta$={x['learning_rate']}, trees={m['xgb_trees_final']} \\\\\n")
    open(os.path.join(TAB, "res_macros.tex"), "w").write("\n".join(macros) + "\n")


STRAT = ["none", "threshold", "class_weight", "undersample", "smote"]
SN = {"none": "None ($t$=0.5)", "threshold": "Threshold moving", "class_weight": "Class weight",
      "undersample": "Undersampling", "smote": "SMOTE"}


def imbalance():
    macros = []
    with open(os.path.join(TAB, "tab_imbalance.tex"), "w") as f:
        for uc in UCS:
            path = os.path.join(RES, f"imbalance_{uc}.json")
            r = json.load(open(path))
            for li, learner in enumerate(["logistic", "xgboost"]):
                for si, s in enumerate(STRAT):
                    e = r["results"][learner][s]
                    lead = UC[uc] if li == 0 and si == 0 else ""
                    lname = MN[learner] if si == 0 else ""
                    f.write(f"{lead} & {lname} & {SN[s]} & {e['roc_auc']:.3f} & {e['pr_auc']:.3f} & {e['brier']:.3f} & {e['ece']:.3f} & "
                            f"{e['accuracy']:.3f} & {e['balanced_accuracy']:.3f} & {e['recall']:.3f} & {e['specificity']:.3f} \\\\\n")
                if li == 0:
                    f.write("\\cmidrule(l){2-11}\n")
            f.write("\\midrule\n" if uc != UCS[-1] else "")
            u = {"bnpl": "Bnpl", "car_loan": "Car", "home_loan": "Home", "sme_lending": "Sme"}[uc]
            x = r["results"]["xgboost"]
            macros += [f"\\newcommand{{\\imbNoneAcc{u}}}{{{x['none']['accuracy'] * 100:.1f}}}",
                       f"\\newcommand{{\\imbNoneRec{u}}}{{{x['none']['recall'] * 100:.1f}}}",
                       f"\\newcommand{{\\imbCwEce{u}}}{{{x['class_weight']['ece']:.3f}}}",
                       f"\\newcommand{{\\imbThrEce{u}}}{{{x['threshold']['ece']:.3f}}}",
                       f"\\newcommand{{\\imbThrRec{u}}}{{{x['threshold']['recall'] * 100:.1f}}}",
                       f"\\newcommand{{\\imbCwRec{u}}}{{{x['class_weight']['recall'] * 100:.1f}}}"]
    open(os.path.join(TAB, "imb_macros.tex"), "w").write("\n".join(macros) + "\n")


EXTRA = ["woe_lr", "lightgbm", "catboost", "hist_gbm", "extra_trees", "mlp"]
EN = {"woe_lr": "WoE-LR", "lightgbm": "LightGBM", "catboost": "CatBoost", "hist_gbm": "HistGBM",
      "extra_trees": "ExtraTrees", "mlp": "MLP"}


def extra_models():
    """All ten learners side by side (test AUC), plus the stack-vs-learner DeLong difference for the extras."""
    for fs in ("deployable", "research"):
        with open(os.path.join(TAB, f"tab_all_models_{fs}.tex"), "w") as f:
            for uc in UCS:
                m, _ = load(uc, fs)
                path = os.path.join(RES, f"extra_{uc}_{fs}.json")
                ex = json.load(open(path))["models"] if os.path.exists(path) else {}
                dsb = m.get("delong_stack_vs_base", {})
                # learner minus stack, same sign convention as the extra learners; the stack row is the reference
                rows = [(MN[n], m["test"][n]["roc_auc"], m["test"][n]["ks"], m["test"][n]["brier"],
                         {"auc_diff": -dsb[n]["auc_diff"], "p_value": dsb[n]["p_value"]} if n in dsb else None) for n in MODELS]
                rows += [(EN[n], ex[n]["roc_auc"], ex[n]["ks"], ex[n]["brier"], ex[n]["delong_vs_stacking"]) for n in EXTRA if n in ex]
                best = max(r[1] for r in rows)
                for i, (name, auc, ks, br, d) in enumerate(rows):
                    a = f"\\textbf{{{auc:.4f}}}" if auc == best else f"{auc:.4f}"
                    dd = "reference" if d is None else f"{d['auc_diff']:+.4f} ({fmt_p(d['p_value'])})"
                    f.write(f"{UC[uc] if i == 0 else ''} & {name} & {a} & {ks:.3f} & {br:.4f} & {dd} \\\\\n")
                f.write("\\midrule\n" if uc != UCS[-1] else "")
    # bar chart: research-set test AUC of all learners per use case
    fig, axes = plt.subplots(1, 4, figsize=(7.16, 2.2), sharey=False)
    for k, uc in enumerate(UCS):
        m, _ = load(uc, "research")
        path = os.path.join(RES, f"extra_{uc}_research.json")
        ex = json.load(open(path))["models"] if os.path.exists(path) else {}
        names = [MN[n] for n in MODELS] + [EN[n] for n in EXTRA if n in ex]
        vals = [m["test"][n]["roc_auc"] for n in MODELS] + [ex[n]["roc_auc"] for n in EXTRA if n in ex]
        order = np.argsort(vals)
        ax = axes[k]
        cols = ["#1f2933" if names[i] == "Stacking" else "#2a6fdb" for i in order]
        ax.barh(range(len(order)), [vals[i] for i in order], color=cols, height=0.6)
        ax.set_yticks(range(len(order)), [names[i] for i in order], fontsize=6)
        lo = min(vals) - 0.02
        ax.set_xlim(lo, max(vals) + 0.01)
        ax.set_title(UC[uc])
        ax.set_xlabel("test AUC", fontsize=6.5)
        ax.tick_params(axis="x", labelsize=6)
        ax.grid(axis="y", visible=False)
    fig.tight_layout()
    save(fig, "fig_all_models_research")


def imbalance_figure():
    fig, axes = plt.subplots(1, 3, figsize=(7.16, 2.25))
    metrics_ = [("roc_auc", "Test AUC"), ("balanced_accuracy", "Balanced accuracy"), ("ece", "ECE (calibration error)")]
    colors = {"none": "#9aa3ad", "threshold": "#2a6fdb", "class_weight": "#e07b39", "undersample": "#2e9e6a", "smote": "#7b4fd0"}
    width = 0.16
    for k, (key, title) in enumerate(metrics_):
        ax = axes[k]
        for j, s in enumerate(STRAT):
            vals = [json.load(open(os.path.join(RES, f"imbalance_{uc}.json")))["results"]["xgboost"][s][key] for uc in UCS]
            ax.bar(np.arange(len(UCS)) + (j - 2) * width, vals, width=width, color=colors[s], label=SN[s].replace("$t$", "t"))
        ax.set_xticks(range(len(UCS)), [{"bnpl": "BNPL", "car_loan": "Car", "home_loan": "Home", "sme_lending": "SME"}[u] for u in UCS], fontsize=6.2)
        ax.set_title(title)
        ax.tick_params(axis="y", labelsize=6)
        if key == "roc_auc":
            ax.set_ylim(0.55, 0.82)
    # one shared legend above the panels so it never covers bars
    h, l = axes[0].get_legend_handles_labels()
    fig.legend(h, l, loc="upper center", ncol=len(STRAT), fontsize=6, frameon=False, bbox_to_anchor=(0.5, 1.0))
    fig.tight_layout(rect=(0, 0, 1, 0.9))
    save(fig, "fig_imbalance")


def fmt_p(p):
    return "$<$0.001" if p < 0.001 else f"{p:.3f}"


if __name__ == "__main__":
    for fs in ("deployable", "research"):
        curves(fs)
        calibration(fs)
        importance(fs)
    score_distribution()
    tables()
    imbalance()
    imbalance_figure()
    extra_models()
    print("report results written")
