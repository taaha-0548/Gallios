// Gallios slide kit: theme, layouts and the reusable parts of docs/presentation/Gallios-Presentation.pptx.
// Usage: const d = require('<skill>/scripts/gallios')({ title, sections }); ... await d.save('out.pptx');
// All sizes are inches on a 13.33 x 7.5 slide.
const fs = require('fs'), path = require('path'), PptxGenJS = require('pptxgenjs'), JSZip = require('jszip');

const ASSETS = path.join(__dirname, '..', 'assets');
const asset = f => path.join(ASSETS, f);
const FONTS = { head: 'Century Gothic', body: 'Calibri' };
const COLORS = {
  dk1: '111827', lt1: 'FFFFFF', dk2: '4B5563', lt2: 'EEF0FF',
  accent1: '4F46E5', accent2: '111827', accent3: 'A5A0F0', accent4: 'D3CFFA', accent5: 'B45309', accent6: '15803D',
  hlink: '4F46E5', folHlink: '4338CA',
};
const GRID = 'D9D8EA';           // table borders and chart grid lines (these options accept hex only)
const LEFT = 0.75, WIDTH = 11.7; // content margin and full content width

// pptxgenjs cannot write theme colours, so put ours in after the file is built.
async function applyTheme(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file)), name = 'ppt/theme/theme1.xml';
  const old = await zip.file(name).async('string');
  const scheme = '<a:clrScheme name="Gallios">' + Object.entries(COLORS).map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('') + '</a:clrScheme>';
  const xml = old.replace(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/, scheme).replace(/(<a:theme [^>]*?name=")[^"]*"/, '$1Gallios"');
  if (!xml.includes(scheme)) throw new Error('theme colours were not applied');
  zip.file(name, xml);
  for (const f of Object.values(zip.files)) if (f.dir) delete zip.files[f.name]; // folder entries can stop cloud editors opening the file
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

module.exports = function deck({ title, sections, header = 'Credit scoring for Pakistani open finance', author = 'Gallios Project Team' }) {
  if (!title || !sections || !sections.length) throw new Error('deck() needs a title and at least one section name');
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE'; p.title = title; p.author = author; p.subject = title;
  p.theme = { headFontFace: FONTS.head, bodyFontFace: FONTS.body };
  const S = p.SchemeColor;
  const c = { ink: S.text1, muted: S.text2, white: S.background1, indigo: S.accent1, black: S.accent2, mid: S.accent3, light: S.accent4, amber: S.accent5, green: S.accent6 };

  // ---- layouts ----
  const ph = (name, type, x, y, w, h, fontSize, color, o = {}) => ({ placeholder: { options: { name, type, x, y, w, h, fontSize, color, align: 'left', valign: 'top', margin: 0, ...o }, text: '' } });
  const ttl = (x, y, w, h, size = 28) => ph('title', 'title', x, y, w, h, size, c.ink, { bold: true, lineSpacingMultiple: 0.95 });
  const lead = (x, y, w, h, size = 16) => ph('lead', 'body', x, y, w, h, size, c.muted, { paraSpaceAfter: 8 });
  const source = () => ph('source', 'body', LEFT, 6.93, 11, 0.28, 10.5, c.muted, { valign: 'middle' });
  const orn = (f, x, y, s, t) => ({ image: { path: asset(`orn-${f}.png`), x, y, w: s, h: s, transparency: t } });
  const top = () => [
    { image: { path: asset('lockup-sm.png'), x: LEFT - 0.045, y: 0.36, w: 1.13, h: 0.35 } },
    { text: { text: header, options: { x: 4.2, y: 0.4, w: 4.93, h: 0.26, fontSize: 10.5, color: c.muted, align: 'center', valign: 'middle', margin: 0, isTextBox: true } } },
    { line: { x: LEFT, y: 0.84, w: 11.83, h: 0, line: { color: c.ink, width: 0.5, transparency: 45 } } },
    ph('section', 'body', 9.2, 0.4, 2.85, 0.26, 10.5, c.muted, { align: 'right', valign: 'middle' })];
  const pageNo = { x: 12.12, y: 0.4, w: 0.46, h: 0.26, fontSize: 10.5, bold: true, color: c.ink, align: 'right', valign: 'middle', margin: 0 };
  const layout = (name, bg, objects, numbered = true) => p.defineSlideMaster({ title: name, background: { path: asset(bg) }, objects, ...(numbered ? { slideNumber: pageNo } : {}) });
  layout('COVER', 'bg-cover.jpg', [orn('aster', 10.9, -0.55, 2.9, 40), orn('blob', 8.9, 6.25, 2.6, 45), ttl(LEFT, 2.35, 5.3, 1.5, 30), lead(LEFT, 4.0, 4.9, 0.9, 18), ph('by', 'body', LEFT, 5.15, 5.25, 0.8, 14, c.ink, { bold: true })], false);
  layout('SPLIT_L', 'bg-a.jpg', [orn('aster', -1.0, 4.7, 2.15, 50), ...top(), ttl(LEFT, 1.3, 4.35, 1.6), lead(LEFT, 3.02, 4.2, 1.65), source()]);
  layout('SPLIT_R', 'bg-b.jpg', [orn('blob', 11.3, 5.3, 2.5, 50), ...top(), ttl(8.2, 1.3, 4.25, 1.6), lead(8.2, 3.02, 4.15, 1.45), source()]);
  layout('WIDE', 'bg-c.jpg', [orn('fan', 10.95, 0.77, 1.5, 45), ...top(), ttl(LEFT, 1.22, 10.0, 0.6), source()]);
  layout('CLOSE', 'bg-cover.jpg', [orn('aster', 11.75, 5.95, 2.4, 40), orn('blob', -0.8, 5.5, 2.5, 50), ttl(LEFT, 2.2, 4.3, 1.1, 36), lead(LEFT, 3.5, 4.0, 1.3, 18)], false);
  const LAYOUTS = { COVER: ['lead', 'by'], SPLIT_L: ['lead', 'source'], SPLIT_R: ['lead', 'source'], WIDE: ['source'], CLOSE: ['lead'] };
  sections.forEach(t => p.addSection({ title: t }));

  // ---- slide ----
  // opts: lead, source, by (cover only), notes
  function slide(name, section, text, opts = {}) {
    if (!LAYOUTS[name]) throw new Error(`unknown layout ${name}; use ${Object.keys(LAYOUTS).join(', ')}`);
    const at = sections.indexOf(section);
    if (at < 0) throw new Error(`unknown section "${section}"; use ${sections.join(', ')}`);
    for (const k of ['lead', 'by', 'source']) if (opts[k] && !LAYOUTS[name].includes(k)) throw new Error(`layout ${name} has no "${k}" text`);
    const s = p.addSlide({ masterName: name, sectionTitle: section });
    s.addText(text, { placeholder: 'title' });
    for (const k of LAYOUTS[name]) if (opts[k]) s.addText(opts[k], { placeholder: k });
    if (name === 'COVER' || name === 'CLOSE') s.addImage({ path: asset('lockup-lg.png'), x: LEFT - 0.11, y: name === 'COVER' ? 1.0 : 0.9, w: 2.75, h: 0.88, altText: 'Gallios logo' });
    else {
      s.addText(section, { placeholder: 'section' });
      const y0 = 3.7 - sections.length * 0.12; // progress dots, one per section
      sections.forEach((_, i) => s.addShape('ellipse', { x: 12.84, y: y0 + i * 0.24, w: 0.11, h: 0.11, objectName: `Section dot ${i + 1}`, fill: i === at ? { color: c.indigo } : { color: c.white, transparency: 100 }, line: { color: i === at ? c.indigo : c.muted, width: 0.75 } }));
    }
    if (opts.notes) s.addNotes(opts.notes);
    return s;
  }

  // ---- parts ----
  const text = (s, t, x, y, w, h, o = {}) => s.addText(t, { x, y, w, h, margin: 0, isTextBox: true, fontSize: 14, color: c.ink, valign: 'top', ...o });
  const heading = (s, t, x, y, w, h, o = {}) => text(s, t, x, y, w, h, { fontFace: '+mj-lt', bold: true, fontSize: 16, valign: 'middle', ...o });
  const caption = (s, t, x, y, w) => text(s, t, x, y, w, 0.28, { fontSize: 13, bold: true, valign: 'middle' });
  // tone: 'a' indigo, 'w' white (on indigo or black), 'k' black
  function icon(s, key, tone, x, y, size) {
    const f = asset(`icons/${key}-${tone}.png`);
    if (!fs.existsSync(f)) throw new Error(`no icon "${key}" in tone "${tone}"; see assets/icons or run scripts/add-icon.js`);
    s.addImage({ path: f, x, y, w: size, h: size, altText: `${key} icon` });
  }
  const box = (s, x, y, w, h, fill, line, r, name) => s.addShape('roundRect', { x, y, w, h, rectRadius: r, fill: { color: fill }, line, objectName: name });
  const panel = (s, x, y, w, h, name = 'Panel') => box(s, x, y, w, h, c.white, { color: c.light, width: 0.75 }, 0.13, name);
  const card = (s, x, y, w, h, name = 'Indigo card') => box(s, x, y, w, h, c.indigo, { color: c.indigo, width: 0 }, 0.13, name);
  // black corner tile on the top right of a card; mark is a number or an icon name
  function tile(s, x, y, w, mark) {
    const tx = x + w - 0.25, ty = y - 0.17;
    box(s, tx, ty, 0.42, 0.42, c.black, { color: c.black, width: 0 }, 0.09, 'Corner tile');
    if (/^\d+$/.test(mark)) s.addText(String(mark), { x: tx, y: ty, w: 0.42, h: 0.42, margin: 0, isTextBox: true, align: 'center', valign: 'middle', fontSize: 13, bold: true, color: c.white });
    else icon(s, mark, 'w', tx + 0.1, ty + 0.1, 0.22);
  }
  // card with icon, heading and text. opts: icon, hot (indigo, one per slide), tile
  function infoCard(s, x, y, w, h, head, bodyText, o = {}) {
    (o.hot ? card : panel)(s, x, y, w, h, head);
    if (o.tile) tile(s, x, y, w, String(o.tile));
    const dx = o.icon ? 0.47 : 0;
    if (o.icon) icon(s, o.icon, o.hot ? 'w' : 'a', x + 0.25, y + 0.21, 0.34);
    heading(s, head, x + 0.25 + dx, y + 0.18, w - 0.5 - dx, 0.4, { color: o.hot ? c.white : c.ink });
    text(s, bodyText, x + 0.25, y + 0.7, w - 0.5, h - 0.85, { color: o.hot ? c.white : c.muted });
  }
  // big number on an indigo card
  function stat(s, x, y, w, number, label, mark) {
    card(s, x, y, w, 1.45, 'Statistic card');
    if (mark) tile(s, x, y, w, String(mark));
    heading(s, number, x + 0.25, y + 0.15, w - 0.6, 0.55, { fontSize: 28, color: c.white });
    text(s, label, x + 0.25, y + 0.75, w - 0.5, 0.6, { color: c.white });
  }
  // full-width indigo statement. Wrap key words in *stars* to highlight them; \n starts a new line.
  function statement(s, t, y = 2.05, h = 2.45) {
    card(s, LEFT, y, WIDTH, h, 'Statement card');
    const runs = [];
    t.split('\n').forEach((l, i, all) => {
      const parts = l.split('*').map((v, j) => ({ text: v, options: j % 2 ? { bold: true, color: c.indigo, highlight: COLORS.lt1 } : { bold: true, color: c.white } })).filter(r => r.text);
      if (i < all.length - 1) parts[parts.length - 1].options.breakLine = true;
      runs.push(...parts);
    });
    s.addText(runs, { x: LEFT + 0.4, y: y + 0.1, w: WIDTH - 0.8, h: h - 0.2, margin: 0, isTextBox: true, fontFace: '+mj-lt', fontSize: 26, valign: 'middle', lineSpacingMultiple: 1.15, objectName: 'Statement' });
  }
  // straight connector with an arrow head. opts: dash, both, end:false
  const arrow = (s, x1, y1, x2, y2, o = {}) => s.addShape('line', { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipH: x2 < x1, flipV: y2 < y1, objectName: 'Connector', line: { color: c.indigo, width: 1.5, dashType: o.dash ? 'dash' : 'solid', ...(o.end === false ? {} : { endArrowType: 'triangle' }), ...(o.both ? { beginArrowType: 'triangle' } : {}) } });
  // steps: [[heading, text, icon], ...] in one row; hot = index of the step to stress
  function steps(s, list, y, h = 1.9, hot = -1) {
    const gap = 0.42, w = (WIDTH - gap * (list.length - 1)) / list.length;
    list.forEach((r, i) => {
      const x = LEFT + i * (w + gap);
      infoCard(s, x, y, w, h, r[0], r[1], { icon: r[2], hot: i === hot });
      if (i < list.length - 1) arrow(s, x + w + 0.06, y + h / 2, x + w + gap - 0.06, y + h / 2);
    });
  }
  // rows[0] is the header. opts: x, y, w, colW, rowH, fontSize, numeric (columns to right-align), stress (row to tint)
  function table(s, rows, o) {
    const num = o.numeric || [];
    s.addTable(rows.map((r, i) => r.map((v, j) => ({ text: String(v), options: { align: num.includes(j) ? 'right' : 'left', bold: i === 0 || j === 0, color: i === 0 ? c.white : j === 0 || i === o.stress ? c.ink : c.muted, fill: { color: i === 0 ? c.indigo : i === o.stress ? c.light : c.white } } }))),
      { x: o.x ?? LEFT, y: o.y, w: o.w ?? WIDTH, colW: o.colW, rowH: o.rowH ?? 0.42, fontSize: o.fontSize ?? 14, valign: 'middle', border: { type: 'solid', pt: 0.5, color: GRID }, margin: [0.03, 0.12, 0.03, 0.12], objectName: o.name || 'Table' });
  }
  // shared chart look; spread it first, then add position and your own options
  const chartStyle = () => ({
    catAxisLabelFontFace: '+mn-lt', valAxisLabelFontFace: '+mn-lt', catAxisLabelFontSize: 12, valAxisLabelFontSize: 11, catAxisLabelColor: c.ink, valAxisLabelColor: c.muted,
    dataLabelFontFace: '+mn-lt', dataLabelFontSize: 11, dataLabelColor: c.ink, legendFontFace: '+mn-lt', legendFontSize: 12, legendColor: c.ink,
    valAxisTitleFontFace: '+mn-lt', valAxisTitleFontSize: 11, valAxisTitleColor: c.muted, catAxisTitleFontFace: '+mn-lt', catAxisTitleFontSize: 11, catAxisTitleColor: c.muted,
    valGridLine: { color: GRID, size: 0.5 }, catGridLine: { style: 'none' }, valAxisLineShow: false, catAxisLineShow: true, showTitle: false });
  // series order for comparisons: light, mid, black, indigo. Indigo is always the result you argue for.
  const SERIES = [c.light, c.mid, c.black, c.indigo];
  // series: [{ name, values }]
  function barChart(s, labels, series, o) {
    const many = series.length > 1, colors = SERIES.slice(-series.length);
    if (series.length > SERIES.length) throw new Error('use at most four series in one chart');
    s.addChart(p.charts.BAR, series.map(r => ({ name: r.name, labels, values: r.values })), { ...chartStyle(), barDir: 'col', barGrouping: 'clustered', barGapWidthPct: 45, chartColors: colors, showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.00', showLegend: many, legendPos: 'b', ...o });
  }
  // visible text is the address; the link opens the page
  const link = (s, url, x, y, w, o = {}) => s.addText([{ text: url.replace(/^https?:\/\/(www\.)?/, ''), options: { hyperlink: { url, tooltip: 'Open ' + url } } }], { x, y, w, h: 0.4, margin: 0, isTextBox: true, fontSize: 13, color: c.indigo, valign: 'middle', ...o });

  async function save(file) { await p.writeFile({ fileName: file }); await applyTheme(file); return file; }
  return { pptx: p, colors: c, GRID, LEFT, WIDTH, slide, text, heading, caption, icon, panel, card, tile, infoCard, stat, statement, arrow, steps, table, chartStyle, barChart, link, save };
};
