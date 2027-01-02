---
name: gallios-slides
description: Make or extend PowerPoint slides in the Gallios presentation style - lavender backgrounds, indigo cards, black corner tiles, Century Gothic titles, native charts and tables. Use whenever someone asks for Gallios slides, a deck, a pitch, a viva or progress presentation, or wants to add, change or restyle a slide in docs/presentation/Gallios-Presentation.pptx.
---

# Gallios slides

Every Gallios presentation shares the look of `docs/presentation/Gallios-Presentation.pptx`. This folder holds that look as a template and as code.

| File | What it is |
|---|---|
| `Gallios-Template.pptx` | One slide per layout, with placeholder text. Open it in PowerPoint and start typing; no code needed. |
| `scripts/gallios.js` | Theme, layouts and slide parts. **Change a style here, never inside one slide.** |
| `scripts/example.js` | Builds the template. Read it as the worked example for every part. |
| `scripts/render.ps1` | Saves each slide as a PNG, for checking (Windows, PowerPoint). |
| `scripts/insert-slides.ps1` | Copies new slides into an existing deck and writes a new file (Windows, PowerPoint). |
| `scripts/add-icon.js` | Adds a Lucide icon in the three deck colours. |
| `assets/` | Backgrounds, ornaments, logo and icons. |

## Working by hand in PowerPoint

1. Copy `Gallios-Template.pptx` and rename the copy.
2. Duplicate the slide closest to what you need and replace its text.
3. Take colours from the theme palette, not "More Colors", and keep the theme fonts.
4. To add a slide to the main deck, paste it with **Use Destination Theme**, then fix the section name and the dots on the right.

## Working with code

Run once in this folder: `npm ci`. Then, from a script kept outside the repo or in a `scratch/` folder:

```js
const d = require('<repo>/.claude/skills/gallios-slides/scripts/gallios')({ title: 'Progress review', sections: ['Context', 'Results', 'Next'] });
const s = d.slide('SPLIT_L', 'Results', 'The stack ranks first on all four products', {
  lead: 'The lead over XGBoost alone is small.', source: 'Held-out 20% test split.', notes: 'What to say aloud.' });
d.barChart(s, ['BNPL', 'Car'], [{ name: 'XGBoost', values: [0.790, 0.664] }, { name: 'Stack', values: [0.790, 0.664] }],
  { x: 5.4, y: 1.6, w: 7.05, h: 5.1, valAxisMinVal: 0.5, valAxisMaxVal: 0.85, dataLabelFormatCode: '0.000', altText: 'Test AUC by product' });
d.save('progress.pptx');
```

Positions are inches on a 13.33 x 7.5 slide. Content runs from x 0.75 to 12.45 and must end above y 6.85, where the source line starts.

### Layouts

| Name | Use it for | Free area (x, y to x, y) |
|---|---|---|
| `COVER` | First slide. Takes `lead` and `by` (team, supervisor). | 6.35, 1.7 to 12.75, 6.2 |
| `WIDE` | Diagrams, tables, processes, statements. Title on one line. | 0.75, 2.0 to 12.45, 6.85 |
| `SPLIT_L` | Title and `lead` on the left, chart or cards on the right. | 5.5, 1.3 to 12.45, 6.85 |
| `SPLIT_R` | The mirror image. Alternate it with `SPLIT_L`. | 0.75, 1.3 to 7.75, 6.85 |
| `CLOSE` | Last slide: questions and takeaways. | 5.9, 1.2 to 12.3, 6.5 |

### Parts

`infoCard`, `stat`, `statement` (wrap key words in `*stars*`), `steps`, `table`, `barChart`, `link`, `panel`, `card`, `tile`, `icon`, `arrow`, `heading`, `caption`, `text`. For any other chart call `s.addChart(...)` and spread `d.chartStyle()` first. Options are documented above each function in `gallios.js`.

Icon tones are `a` (indigo, on white), `w` (white, on indigo or black) and `k` (black). If an icon is missing, run `npm install --no-save react react-dom react-icons sharp`, then `node scripts/add-icon.js phone LuPhone`.

## Style rules

**Colour**

| Role | Hex | Where |
|---|---|---|
| Indigo | `#4F46E5` | The one thing that matters on the slide, icons, table headers, links |
| Ink | `#111827` | Titles, corner tiles, the strongest comparison series |
| Grey | `#4B5563` | Body text |
| Lavender | `#A5A0F0`, `#D3CFFA` | Weaker series, tinted row, card borders |
| Amber, green | `#B45309`, `#15803D` | Warning and success only |

- Use one solid indigo card per slide. Two compete and neither stands out.
- In charts, indigo is our result. Other series go light, mid, black in that order.

**Type**

- Titles are Century Gothic bold: 28 pt, 30 on the cover, 36 on the close. Body is Calibri.
- Body text is 14 to 16 pt, captions 13, table text 13 to 14. Only the header and source line are smaller.
- If text does not fit, cut words or split the slide. Do not shrink the font.

**Writing**

- The title states the finding: "BNPL is easiest to rank, car loans hardest", not "Results". No full stop at the end.
- One message per slide. Put the explanation in the speaker notes.
- No lines under titles, coloured edge strips, clip art, emoji or 3D charts.

**Results and honesty**

- Use native charts and tables so that people can click them and read the numbers. Do not paste chart screenshots.
- Take every number from the report or the saved results files. Never type one from memory.
- The source line names the data, the split and the metric. If an axis does not start at zero, print the values on the bars.
- State limits on the slide: the loan books are public and not Pakistani, the institutions are simulated, and the federated lenders are real data split into groups.
- Show no real personal data: no CNICs, phone numbers or real applicants in screenshots.

## Changing the main deck

`Gallios-Presentation.pptx` is edited by hand in PowerPoint, so it is the source of truth. **Never rebuild it from code: that deletes other people's edits.**

1. Pull first. PowerPoint files cannot be merged, so tell the team when you are editing.
2. Make sure it is closed. A `~$Gallios-Presentation.pptx` file beside it means somebody has it open.
3. Build only the new slides, using the deck's own sections so that the dots match:
   `['Context', 'Product', 'Engine', 'Results', 'Federated learning', 'Privacy and audit', 'Next']`
4. Insert them into a new file:
   `pwsh scripts/insert-slides.ps1 -From new.pptx -First 1 -Last 1 -Into <deck> -After 7 -Out deck-new.pptx`
5. Check the new file as below, then replace the deck with it.

## Check before you share

1. Run `pwsh scripts/render.ps1 deck.pptx out` and **look at every slide you changed**. On Mac or Linux, export the slides from PowerPoint or LibreOffice instead.
2. Look for text that overflows or wraps badly, overlapping shapes, pale text and uneven gaps.
3. Check each number against its source, and click each link.
4. Play the video once in slideshow mode if the deck has one.
5. Confirm that the slides you did not touch are unchanged.
