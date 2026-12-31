"""Table for the synthetic-training-data experiment (synth_oversample.py): test AUC of tuned LightGBM trained on real
data, real data plus synthetic defaulters (SMOTE-NC, Gaussian copula), and on a fully synthetic book (TSTR).
Usage: python -I report_synth.py <models_v3> <ieee_report_dir>"""
import json
import os
import sys

UC = {"bnpl": "BNPL", "car_loan": "Car", "home_loan": "Home", "sme_lending": "SME"}


def cell(r, k):
    x = r[k]
    p = x["delong_p"]
    star = "" if p < 0.05 else "$^{\\mathrm{ns}}$"
    return f"{x['roc_auc']:.3f} ({x['delong_diff_vs_none']:+.3f}){star}"


def main():
    models, out = sys.argv[1:3]
    rows, ece = [], {}
    for uc, name in UC.items():
        f = os.path.join(models, "synth", f"synth_{uc}.json")
        if not os.path.exists(f):
            continue
        r = json.load(open(f))
        rows.append(f"{name} & {r['synthetic_defaulters_added']:,} & {r['none']['roc_auc']:.3f} & {cell(r, 'smote_nc')} & "
                    f"{cell(r, 'copula')} & {cell(r, 'tstr')}\\\\".replace(",", "{,}"))
        ece[uc] = (r["none"]["ece"], r["smote_nc"]["ece"], r["copula"]["ece"])
    with open(os.path.join(out, "tables", "tab_synth.tex"), "w") as fh:
        fh.write("\n".join(rows) + "\n")
    # macros for the text: worst ECE after oversampling vs real-only
    with open(os.path.join(out, "tables", "synth_macros.tex"), "w") as fh:
        if ece:
            worst = max(ece.items(), key=lambda kv: max(kv[1][1:]))
            fh.write(f"\\newcommand{{\\synthEceUc}}{{{UC[worst[0]]}}}\n")
            fh.write(f"\\newcommand{{\\synthEceNone}}{{{worst[1][0]:.3f}}}\n")
            fh.write(f"\\newcommand{{\\synthEceOver}}{{{max(worst[1][1:]):.3f}}}\n")
        disc = [r2[k]["real_vs_synthetic_auc"] for r2 in (json.load(open(os.path.join(models, "synth", f"synth_{u}.json")))
                for u in ece) for k in ("smote_nc", "copula")]
        fh.write(f"\\newcommand{{\\synthDiscMin}}{{{min(disc):.2f}}}\n\\newcommand{{\\synthDiscMax}}{{{max(disc):.2f}}}\n")
        sme = json.load(open(os.path.join(models, "synth", "synth_sme_lending.json")))
        fh.write(f"\\newcommand{{\\synthSmeRate}}{{{100 * sme['none']['test_default_rate']:.1f}}}\n")
        fh.write(f"\\newcommand{{\\synthSmePd}}{{{100 * sme['copula']['mean_pd']:.0f}}}\n")
    print(f"wrote tab_synth.tex: {len(rows)} use cases")


if __name__ == "__main__":
    main()
