#!/bin/bash
# render one diagram: bash render.sh tikz_arch 21
cd "$(dirname "$0")"
sed "s/paperwidth=21cm/paperwidth=${2:-21}cm/" t.tex > t_$1.tex
pdflatex -interaction=nonstopmode "\def\FIG{$1}\input{t_$1.tex}" > /dev/null 2>&1
grep -n "^!" t_$1.log | head -5
python -I -c "import fitz,sys; d=fitz.open(sys.argv[1]); d[0].get_pixmap(dpi=170).save(sys.argv[2])" t_$1.pdf "$1.png"
echo "wrote figtest/$1.png"
