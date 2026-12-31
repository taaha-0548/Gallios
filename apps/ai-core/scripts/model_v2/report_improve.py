"""Table for the v4 information experiment (improve_ids.py): research-set stack, tuned LightGBM, and LightGBM with the
origination-time identifiers. Usage: python -I report_improve.py <models_v3> <ieee_report_dir>"""
import json
import os
import sys

UC = {"bnpl": "BNPL", "car_loan": "Car", "home_loan": "Home", "sme_lending": "SME"}
NEW = {"car_loan": "dealer, area, officer", "sme_lending": "bank, county, district", "bnpl": "--", "home_loan": "--"}


def main():
    models, out = sys.argv[1:3]
    rows = []
    for uc, name in UC.items():
        r = json.load(open(os.path.join(models, "improve", f"improve_{uc}.json")))
        stack = json.load(open(os.path.join(models, f"metrics_{uc}_research.json")))
        s = stack["test"]["stacking"]["roc_auc"]
        base = r["baseline"]["auc_test"]
        w = r.get("with_ids")
        wide = os.path.join(models, "improve", f"improve_{uc}_wide.json")
        if w is None and os.path.exists(wide):                 # BNPL: wide credit-history aggregates (hc_wide.py)
            x = json.load(open(wide))
            base = x["baseline"]["auc_test"]                    # three-seed average, same as the wide model
            w = {"auc_test": x["wide"]["auc_test"], "delong_diff": x["delong_diff"], "delong_p": x["delong_p"]}
            NEW[uc] = f"{x['wide']['n_features'] - x['baseline']['n_features']} history aggregates"
        ids = f"{w['auc_test']:.3f}" if w else "--"
        delta = (f"{w['delong_diff']:+.3f} ($<$0.001)" if w["delong_p"] < 0.001 else f"{w['delong_diff']:+.3f} ({w['delong_p']:.3f})") if w else "--"
        rows.append(f"{name} & {r['n_features']} & {s:.3f} & {base:.3f} & {NEW[uc]} & {ids} & {delta}\\\\")
    with open(os.path.join(out, "tables", "tab_improve.tex"), "w") as f:
        f.write("\n".join(rows) + "\n")
    print("wrote tab_improve.tex")


if __name__ == "__main__":
    main()
