#!/bin/bash
# Regenerate every result table/figure from the experiment outputs, then compile the IEEE report.
set -e
cd "$(dirname "$0")/../.."
python -I apps/ai-core/scripts/model_v2/report_results.py apps/ai-core/models_v3 docs/ieee_report
python -I apps/ai-core/scripts/model_v2/report_improve.py apps/ai-core/models_v3 docs/ieee_report
python -I apps/ai-core/scripts/model_v2/report_synth.py apps/ai-core/models_v3 docs/ieee_report
python -I apps/ai-core/scripts/model_pk/report_pk.py apps/ai-core/models_pk apps/ai-core/models_fl data/model_ready_pk docs/ieee_report
python -I apps/ai-core/scripts/federated/report_fl.py apps/ai-core/models_fl docs/ieee_report
cp docs/pakistan_dataset_report/pk_macros.tex docs/ieee_report/tables/pk_macros.tex
cd docs/ieee_report
pdflatex -interaction=nonstopmode main.tex >/dev/null; bibtex main >/dev/null; pdflatex -interaction=nonstopmode main.tex >/dev/null; pdflatex -interaction=nonstopmode main.tex >/dev/null
grep -E "^!|Overfull|Output written" main.log || true
