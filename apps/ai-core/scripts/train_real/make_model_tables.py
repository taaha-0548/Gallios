"""Copy model figures into the dataset report and write its model tables and macros.

Usage (from Gallios/):
    python -I apps/ai-core/scripts/train_real/make_model_tables.py apps/ai-core/models_real_data docs/dataset_report
"""
import json
import os
import shutil
import sys

MODELS, REPORT = (os.path.abspath(a) for a in sys.argv[1:3])
R = json.load(open(os.path.join(MODELS, "all_metrics.json")))
NAME = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME"}
MAC = {"bnpl": "Bnpl", "car_loan": "Car", "home_loan": "Home", "sme_lending": "Sme"}
BASES = [("xgboost", "XGBoost"), ("hist_gbm", "HistGBM"), ("logistic", "Logistic")]

figs = os.path.join(MODELS, "figures")
for f in os.listdir(figs):
    shutil.copy(os.path.join(figs, f), os.path.join(REPORT, "figures", f))


def ms(d):
    return f"{d['mean']:.3f}$\\pm${d['std']:.3f}"


# Table 1: CV AUC per model and test AUC
L = ["\\begin{table*}[!t]", "\\centering",
     "\\caption{ROC-AUC of each base learner, the unweighted average (soft vote) and the stacked ensemble. "
     "CV: mean$\\pm$s.d.\\ over 5 stratified folds of the 80\\% training split. Test: untouched 20\\% split.}",
     "\\label{tab:model_cv}", "\\footnotesize", "\\begin{tabular}{l rrrrr rrrr}", "\\toprule",
     " & \\multicolumn{5}{c}{5-fold CV AUC} & \\multicolumn{4}{c}{Test AUC} \\\\",
     "\\cmidrule(lr){2-6}\\cmidrule(lr){7-10}",
     "Use case & XGBoost & HistGBM & Logistic & Soft vote & Stacked & XGBoost & HistGBM & Logistic & Stacked \\\\",
     "\\midrule"]
for uc, r in R.items():
    cv, te = r["cv"], r["test"]
    L.append(f"{NAME[uc]} & " + " & ".join(ms(cv[k]["roc_auc"]) for k in ["xgboost", "hist_gbm", "logistic", "soft_vote", "ensemble"])
             + " & " + " & ".join(f"{te[k]['roc_auc']:.3f}" for k in ["xgboost", "hist_gbm", "logistic"])
             + f" & \\textbf{{{te['ensemble']['roc_auc']:.3f}}} \\\\")
L += ["\\bottomrule", "\\end{tabular}", "\\end{table*}", ""]
open(os.path.join(REPORT, "tables", "tab_model_cv.tex"), "w", encoding="utf-8").write("\n".join(L))

# Table 2: ranking metrics + operating point on the test set
L = ["\\begin{table*}[!t]", "\\centering",
     "\\caption{Stacked ensemble on the test set. Threshold-free metrics, then the operating point at the "
     "threshold $\\tau$ chosen on out-of-fold predictions (maximum Youden $J$). The last two columns compare "
     "the best achievable plain accuracy with the accuracy of always predicting ``no default''.}",
     "\\label{tab:model_test}", "\\footnotesize", "\\setlength{\\tabcolsep}{4pt}",
     "\\begin{tabular}{l rrrrr rrrrrr rr}", "\\toprule",
     " & \\multicolumn{5}{c}{Threshold-free} & \\multicolumn{6}{c}{At $\\tau$ (Youden)} & \\multicolumn{2}{c}{Plain accuracy} \\\\",
     "\\cmidrule(lr){2-6}\\cmidrule(lr){7-12}\\cmidrule(lr){13-14}",
     "Use case & AUC & Gini & KS & PR-AUC & Brier & $\\tau$ & Bal.\\ acc. & Acc. & Recall & Spec. & F1 & Max & Baseline \\\\",
     "\\midrule"]
for uc, r in R.items():
    e, a = r["test"]["ensemble"], r["test"]["ensemble_max_accuracy_threshold"]
    L.append(f"{NAME[uc]} & {e['roc_auc']:.3f} & {e['gini']:.3f} & {e['ks']:.3f} & {e['pr_auc']:.3f} & {e['brier']:.3f} & "
             f"{e['threshold']:.3f} & {e['balanced_accuracy']:.3f} & {e['accuracy']:.3f} & {e['recall']:.3f} & "
             f"{e['specificity']:.3f} & {e['f1']:.3f} & {a['accuracy']:.3f} & {r['majority_baseline_accuracy']:.3f} \\\\")
L += ["\\bottomrule", "\\end{tabular}", "\\end{table*}", ""]
open(os.path.join(REPORT, "tables", "tab_model_test.tex"), "w", encoding="utf-8").write("\n".join(L))

# Table 3: confusion matrices
L = ["\\begin{table}[!t]", "\\centering",
     "\\caption{Test-set confusion matrices of the stacked ensemble at $\\tau$}", "\\label{tab:confusion}",
     "\\footnotesize", "\\begin{tabular}{l rrrr}", "\\toprule",
     "Use case & TN & FP & FN & TP \\\\", "\\midrule"]
for uc, r in R.items():
    c = r["test"]["ensemble"]["confusion"]
    L.append(f"{NAME[uc]} & " + " & ".join(f"{c[k]:,}".replace(",", "{,}") for k in ["tn", "fp", "fn", "tp"]) + " \\\\")
L += ["\\bottomrule", "\\end{tabular}", "\\end{table}", ""]
open(os.path.join(REPORT, "tables", "tab_confusion.tex"), "w", encoding="utf-8").write("\n".join(L))

# Macros for the text
M = {}
for uc, r in R.items():
    k, e, cv = MAC[uc], r["test"]["ensemble"], r["cv"]
    best_single = max(cv[b]["roc_auc"]["mean"] for b, _ in BASES)
    M[f"mTrain{k}"] = f"{r['rows_train']:,}".replace(",", "{,}")
    M[f"mTest{k}"] = f"{r['rows_test']:,}".replace(",", "{,}")
    M[f"mFeat{k}"] = str(r["n_features"])
    M[f"mTrees{k}"] = str(r["xgb_trees_final"])
    M[f"mCvAuc{k}"] = f"{cv['ensemble']['roc_auc']['mean']:.3f}"
    M[f"mCvSd{k}"] = f"{cv['ensemble']['roc_auc']['std']:.3f}"
    M[f"mAuc{k}"] = f"{e['roc_auc']:.3f}"
    M[f"mGini{k}"] = f"{e['gini']:.3f}"
    M[f"mKs{k}"] = f"{e['ks']:.3f}"
    M[f"mBal{k}"] = f"{e['balanced_accuracy']:.3f}"
    M[f"mAcc{k}"] = f"{e['accuracy']:.3f}"
    M[f"mRec{k}"] = f"{e['recall']:.3f}"
    M[f"mSpec{k}"] = f"{e['specificity']:.3f}"
    M[f"mMaxAcc{k}"] = f"{r['test']['ensemble_max_accuracy_threshold']['accuracy']:.3f}"
    M[f"mBase{k}"] = f"{r['majority_baseline_accuracy']:.3f}"
    M[f"mGain{k}"] = f"{cv['ensemble']['roc_auc']['mean'] - best_single:+.3f}"
    for b, _ in BASES:
        M[f"mW{k}{b.replace('_', '').capitalize()}"] = f"{r['meta_coefficients'][b]:.2f}"
# Tuning gains (research models)
for uc, r in R.items():
    t = r.get("tuning")
    if t:
        M[f"mTuneX{MAC[uc]}"] = f"{t['xgboost']['tuning_auc'] - t['xgboost']['default_auc']:+.3f}"

# Serving (live) models vs the legacy v1 models
SERVE = os.path.join(MODELS, "serving_metrics.json")
V1 = os.path.join(MODELS, "v1_registry_metrics.json")
if os.path.exists(SERVE):
    S = json.load(open(SERVE))
    v1 = json.load(open(V1)) if os.path.exists(V1) else {}
    L = ["\\begin{table*}[!t]", "\\centering",
         "\\caption{Models deployed in the AI service (serving feature set, trained only on columns a live "
         "connector payload supplies) compared with the full research models and the previous v1 service models. "
         "v1 was trained on a different, synthetic-target dataset; its 88\\% accuracy is the all-``no default'' "
         "baseline (F1 = 0).}",
         "\\label{tab:model_serving}", "\\footnotesize", "\\setlength{\\tabcolsep}{4pt}",
         "\\begin{tabular}{l r rrrrrr r rr}", "\\toprule",
         " & & \\multicolumn{6}{c}{v2 serving ensemble (test set)} & Research & \\multicolumn{2}{c}{v1 service model} \\\\",
         "\\cmidrule(lr){3-8}\\cmidrule(lr){9-9}\\cmidrule(lr){10-11}",
         "Use case & Features & CV AUC & Test AUC & KS & Bal.\\ acc. & Recall & F1 & Test AUC & Test AUC & F1 \\\\",
         "\\midrule"]
    for uc, s in S.items():
        e, c = s["test"]["ensemble"], s["cv"]["ensemble"]
        ra = R.get(uc, {}).get("test", {}).get("ensemble", {}).get("roc_auc")
        o = v1.get(uc, {})
        L.append(f"{NAME[uc]} & {s['n_features']} & {ms(c['roc_auc'])} & \\textbf{{{e['roc_auc']:.3f}}} & {e['ks']:.3f} & "
                 f"{e['balanced_accuracy']:.3f} & {e['recall']:.3f} & {e['f1']:.3f} & "
                 f"{ra:.3f} & {o.get('test_roc_auc', float('nan')):.3f} & {o.get('test_f1', float('nan')):.3f} \\\\")
        k = MAC[uc]
        M[f"sAuc{k}"] = f"{e['roc_auc']:.3f}"
        M[f"sBal{k}"] = f"{e['balanced_accuracy']:.3f}"
        M[f"sFeat{k}"] = str(s["n_features"])
        M[f"vOneAuc{k}"] = f"{o.get('test_roc_auc', float('nan')):.3f}"
    L += ["\\bottomrule", "\\end{tabular}", "\\end{table*}", ""]
    open(os.path.join(REPORT, "tables", "tab_model_serving.tex"), "w", encoding="utf-8").write("\n".join(L))

# PCA: block components (feature engineering) and the out-of-distribution detector
def _gain(v):
    return "--" if v is None else f"{v:+.4f}"


def _pca_rows(results, setname):
    rows = []
    for uc, r in results.items():
        p, o = r.get("pca") or {}, r.get("ood") or {}
        blocks = p.get("blocks") or {}
        desc = "; ".join(f"{n.replace('_', ' ')} ({len(b['columns'])}$\\to${len(b['explained_variance'])}, "
                         f"{100 * sum(b['explained_variance']):.0f}\\%)" for n, b in blocks.items()) or "none"
        g = p.get("auc_gain") or {}
        used = ", ".join(k for k, v in (("trees", p.get("trees")), ("logistic", p.get("lr"))) if v) or "rejected"
        rows.append(f"{NAME[uc]} & {setname} & \\parbox[t]{{6.2cm}}{{\\raggedright {desc}}} & "
                    f"{_gain(g.get('xgboost'))} & {_gain(g.get('logistic'))} & {used} & "
                    f"{100 * o.get('test_flag_rate', float('nan')):.1f} \\\\")
    return rows


S_all = json.load(open(SERVE)) if os.path.exists(SERVE) else {}
L = ["\\begin{table*}[!t]", "\\centering",
     "\\caption{Principal component analysis in the pipeline. Block PCA: correlated feature groups (columns$\\to$components, "
     "variance retained) and the 3-fold CV AUC change when the components are added to XGBoost or replace the block in "
     "the logistic learner; components are kept only for a gain $\\geq 0.001$. OOD: share of test applicants flagged by "
     "the PCA reconstruction / range detector.}",
     "\\label{tab:pca}", "\\footnotesize", "\\begin{tabular}{l l p{6.2cm} r r l r}", "\\toprule",
     "Use case & Feature set & PCA blocks & $\\Delta$AUC XGB & $\\Delta$AUC LR & Used in & OOD \\% \\\\", "\\midrule"]
L += _pca_rows(R, "research") + (["\\midrule"] + _pca_rows(S_all, "serving") if S_all else [])
L += ["\\bottomrule", "\\end{tabular}", "\\end{table*}", ""]
open(os.path.join(REPORT, "tables", "tab_pca.tex"), "w", encoding="utf-8").write("\n".join(L))

with open(os.path.join(REPORT, "model_macros.tex"), "w", encoding="utf-8") as fh:
    fh.write("% generated by make_model_tables.py from all_metrics.json -- do not edit\n")
    for k, v in M.items():
        fh.write(f"\\newcommand{{\\{k}}}{{{v}}}\n")
print(f"tables + {len(M)} macros written")
