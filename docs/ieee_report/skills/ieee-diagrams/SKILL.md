---
name: ieee-diagrams
description: Draw clean, readable research diagrams (system overviews, pipelines, algorithm steps, flowcharts) for the Gallios IEEE report in the project's shared TikZ style - soft canvas, dashed stage boxes with a tab title, coloured icons, few words. Use whenever a figure is added to or changed in docs/ieee_report, or someone asks for a diagram "like the ones in the report".
---

# Diagrams for the Gallios IEEE report

All report diagrams share one look, modelled on Fig. 3 of SciSketch (EMNLP 2025 demos, p. 406):

- a soft tinted canvas behind the whole figure;
- **numbered stages**, each a dashed rounded box with a tab title on its top edge;
- large, friendly icons, and very few words;
- arrows that run left to right (or top to bottom);
- almost no maths inside the figure: the maths lives in the text.

The figures are TikZ code, not images. They stay sharp at any zoom, use the paper's own font, and anyone can edit them in a text editor.

| File | What it is |
|---|---|
| `docs/ieee_report/figures/tikz_style.tex` | Colours, fonts, box styles, icons and the `\stage` / `\canvas` commands. **Never copy styles into a figure; add them here.** |
| `docs/ieee_report/figures/tikz_*.tex` | One file per figure. Read them as worked examples. |
| `docs/ieee_report/figtest/render.sh` | Renders one figure on its own to a PNG, for checking. |

## The procedure

Do these steps in order. Most bad diagrams start with drawing instead of planning.

### 1. Write the story first

Write the figure as 3–5 numbered steps in plain words before you draw anything. Each step should be at most four words, with one short note under it. Example for federated training:

1. At each lender: summarise own rows
2. Hide: add random masks
3. Add up: masks cancel, only the total is seen
4. Share back: the split
5. Record: fingerprint into the audit trail

If you cannot write it this way, the figure is not ready. Fix the story, not the drawing.

### 2. Choose the size and the reading direction

| Placement | LaTeX | Design width |
|---|---|---|
| One column (most figures) | `\begin{figure}` + `\resizebox{\columnwidth}{!}{\input{figures/tikz_x.tex}}` | 8.6 cm |
| Both columns (overviews, 4–5 stages in a row) | `\begin{figure*}` + `\resizebox{\textwidth}{!}{...}` | 18.2 cm |

Design at roughly the final width. The resizebox should shrink a figure only a little, otherwise the text becomes unreadable. Stages read left to right. A column figure with many steps can use two rows, or a top-to-bottom flowchart (see `tikz_agents.tex`).

### 3. Lay out the stages and the colours

- Call `\canvas{x1}{y1}{x2}{y2}` first. Then call `\stage{x1}{y1}{x2}{y2}{colour}{N \ Title}` once per stage. The corners are top-left and bottom-right, in cm.
- **One colour per stage, or one per idea**, taken from the palette:

| Colour | Use it for |
|---|---|
| `cBlue` / `cBlueL` | the applicant and the input, scores |
| `cPurp` / `cPurpL` | agents and the orchestrator, models being trained |
| `cTeal` / `cTealL` | scoring, LangGraph, decisions that go ahead |
| `cOran` / `cOranL` | audit, highlighted data, the decision |
| `cGold` / `cGoldL` | data sources, banks, SBP |
| `cRed` / `cRedL` | stops, declines, warnings only |
| `cGreen` | "go" or good outcomes only |

  The `...L` shades are light fills; the plain names are for borders, chips and icons.
- Never use a colour that is not in `tikz_style.tex`. If you really need a new one, add it there with a comment.
- Leave at least 0.3 cm between stages and about 0.25 cm of padding inside each stage.

### 4. Fill the stages

| Element | Style | When |
|---|---|---|
| Box with a title and a small note | `\node[blk=cBlue] {Title\\{\ft note}};` | the main thing at a step |
| Filled chip, white text | `\node[chip=cPurp] {LR};` | short labels or a set of items (models, products) |
| Plain text | `lbl` (dark) / `note` (grey, small) | captions under icons, arrow labels |
| Graph node | `gnode` | LangGraph nodes and routers |
| Icon | `\pic[scale=1.3] at (x,y) {bank=cGold};` | one per stage, so the reader can spot it at a glance |

Icons available: `person`, `doc`, `dbicon`, `bank`, `server`, `nnet`, `hist`, `tree`, `lock`, `chain`, `shield`, `gauge`, `grid`, `chat`, `laptop`, `stop`. To add an icon, draw it in `tikz_style.tex` as a `pics/<name>/.style`. Centre it on (0,0), keep it about 0.45 cm tall at scale 1, and let it take a colour argument `#1`.

Fonts: `\fb` is for tab titles (bold), `\fs` for box text and `\ft` for small notes. Never use anything smaller than `\ft`.

### 5. Draw the arrows

- `flow` is the main path, `soft` (dashed grey) is optional or background flow, and `hflow` (red) is a stop or halt path.
- Arrows must start and end on box edges, never inside a box, and never in empty space.
- Make bends right-angled: `(a.east) -- ++(0.3,0) |- (b.west)`. When two boxes are level, use a straight `--`.
- No arrow may cross a box or a text label. If one does, move the boxes; do not add curves.
- Label an arrow only if its meaning is not obvious, with 1–3 words: `node[note, above] {masks cancel}`.

### 6. Words and maths

- Box titles use 1–4 words. A note is at most one short line.
- Use the words of the text: if the paper says "combiner", the figure says "combiner", not "meta-learner".
- Maths only for names the text defines, such as $a_1$ or $c_i$. **No equations inside figures.**
- **Never invent numbers.** Any value in a figure (weights, AUCs, limits) must come from the results files or the report's tables. Add a comment naming the source. An illustration with no data says so in the caption.

### 7. Render it and look at it

```bash
cd docs/ieee_report/figtest
bash render.sh tikz_myfigure 9.4    # column figure; use 19.2 for a two-column figure
```

The PNG is written to `figtest/<name>.png` (the script prints its path, plus any LaTeX error). Open it and check every item:

- [ ] No text touches or overlaps another text, a box edge or an arrow.
- [ ] No arrow ends in empty space or crosses a box.
- [ ] The stages are aligned on one line, and items inside them are spaced evenly.
- [ ] Each colour means one thing, and red and green are only used for stop and go.
- [ ] Someone who has not read the paper can tell the story from the stage titles alone.
- [ ] The figure is legible at 100% zoom of the PDF page.

Then compile the report (`pdflatex main.tex` twice in `docs/ieee_report`). Check `main.log` for `Overfull` and `!` errors, and look at the page.

### 8. Caption

Write the caption as one sentence of what the figure shows. Then give one short clause per numbered stage: "(1) … (2) … (3) …". Do not repeat the whole method; refer to the section for details.

## Minimal template

```latex
% <what the figure shows> (column width, 8.6 cm). Numbers from: <file or table>.
\begin{tikzpicture}[x=1cm,y=1cm]
\canvas{0}{0.35}{8.6}{-2.3}
\stage{0.15}{0}{2.75}{-2.15}{cBlue}{1 \ Input}
\stage{3.0}{0}{5.6}{-2.15}{cPurp}{2 \ Process}
\stage{5.85}{0}{8.45}{-2.15}{cTeal}{3 \ Output}
\pic[scale=1.4] at (1.45,-0.75) {person=cBlue};
\node[blk=cBlue] (a) at (1.45,-1.55) {Applicant\\{\ft consented data}};
\node[chip=cPurp, minimum width=1.6cm] (b) at (4.3,-1.1) {model};
\node[blk=cTeal] (c) at (7.15,-1.1) {Score\\{\ft with reasons}};
\draw[flow] (a.east) -- ++(0.35,0) |- (b.west);
\draw[flow] (b) -- (c);
\end{tikzpicture}
```

To try it, save the template as `figures/tikz_myfigure.tex` and run `bash render.sh tikz_myfigure 9.4`.

## Common mistakes

- Many small boxes holding full sentences. Merge them into a few stages with short titles.
- Formulas inside boxes. Move them to the text and keep the name only.
- Rainbow colouring, where each box has its own colour. Use one colour per stage.
- Arrows that leave a box from the middle of its text, or that run diagonally across the figure.
- A figure designed at 25 cm and squeezed into one column: the text ends up 3 pt high.
- A legend for something the figure could label directly.
