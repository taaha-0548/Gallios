# Gallios dataset report (IEEE LaTeX)

The main file is `main.tex`, written for the IEEEtran conference class. It uses `\input` to pull in:
- `macros.tex`: every number quoted in the text, generated from `stats.json`
- `tables/*.tex`: all tables

Figures are in `figures/` as vector PDFs.

## Compile
- **Overleaf:** upload this whole folder and compile `main.tex` with pdfLaTeX.
- **Local (MiKTeX or TeX Live):** run `pdflatex main.tex` twice so cross-references resolve.

Packages used: `IEEEtran`, `cite`, `amsmath`, `amssymb`, `graphicx`, `booktabs`, `longtable`, `multirow`, `array`, `xcolor`, `tikz`, `hyperref`, `url`. All of these ship with TeX Live and MiKTeX.

## Regenerate after the dataset changes
Run these from `apps/ai-core/scripts/build_dataset/`:

```
python -I build_gallios_datasets.py ../../../../data/external/raw ../../../../data/final
python -I eda_report.py ../../../../data/external/raw ../../../../data/final ../../../../docs/dataset_report
python -I make_macros.py ../../../../docs/dataset_report
```

To regenerate the model results (Section "Model Training and Results"), run from `Gallios/`. The finalized
datasets (version 1.0.0, see `data/final/DATASET_VERSION.json`) are committed in `data/final/`: car and home loan as
`.csv`, BNPL and SME as `.csv.zip` (over GitHub's 100 MB limit; extract, or read directly with `pandas.read_csv`).
Training reads the committed files, so no rebuild is needed.

```
# research models (all columns) -> apps/ai-core/models_real_data, about 50 minutes
python -I apps/ai-core/scripts/train_real/train_gallios_ensembles.py research data/final apps/ai-core/models_real_data
# serving models (connector-mappable columns) -> loaded by the AI service, about 30 minutes
python -I apps/ai-core/scripts/train_real/train_gallios_ensembles.py serving data/final apps/ai-core/app/models
python -I apps/ai-core/scripts/register_models.py
# tables, figures and numbers for the report
python -I apps/ai-core/scripts/train_real/make_model_tables.py apps/ai-core/models_real_data docs/dataset_report
```

The compiled report is `main.pdf`.
