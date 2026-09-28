# Gallios logo — implementation brief for Claude Code

Implement the new Gallios brand mark ("Decision split") in `apps/gallio-web`, replacing the old `GallioMark`. This brief complements `docs/GALLIOS_UI_REDESIGN.md`; follow that document for everything else in the UI.

## 1. What the mark means

A single-stroke **G** whose crossbar runs into the letter and **forks into two unequal branches**. The fork is a decision point, like a split node on the decision-flow canvas; the longer branch ending in a dot is the outcome reached. It says what Gallios does: data flows in, a policy decision splits the path, one outcome is chosen and explained.

## 2. Geometry (exact — do not redraw or "improve")

All variants use a `0 0 64 64` viewBox, `fill="none"`, round caps and joins. There are three drawings of the same mark, chosen by rendered size so it stays legible:

| Variant | Use at | Stroke width | Paths |
|---|---|---|---|
| **full** | 48px and larger | 5 | arc + fork + dot |
| **medium** | 24–40px | 6.5 | arc + fork, no dot |
| **small** | 16–20px | 8 | arc + shorter fork, no dot |

```svg
<!-- full: 48px and up -->
<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M47.56 16.44 A22 22 0 1 0 54 32"/>
  <path d="M54 32 H44 L34 23 M44 32 L31 43"/>
  <circle cx="31" cy="43" r="4.5" fill="currentColor" stroke="none"/>
</svg>

<!-- medium: 24–40px -->
<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M47.56 16.44 A22 22 0 1 0 54 32"/>
  <path d="M54 32 H44 L34 23 M44 32 L31 43"/>
</svg>

<!-- small: 16–20px -->
<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
  <path d="M47.56 16.44 A22 22 0 1 0 54 32"/>
  <path d="M54 32 H45 L37 24 M45 32 L35 42"/>
</svg>
```

Construction for reference: centre (32, 32); arc radius 22 opening at the upper right (−45°) and ending on the horizontal at x 54; crossbar from x 54 to the fork point at x 44; upper branch ends at (34, 23), lower (longer) branch at (31, 43).

## 3. Colour

| Context | Mark colour | Background |
|---|---|---|
| Default (light UI) | `--accent` `#4F46E5` | white or `--canvas` |
| Monochrome | `--text` `#111827` | white or light |
| Reversed | `#FFFFFF` | `--accent` or `#111827` |
| Tinted | `--accent` | `--accent-subtle` `#EEF2FF` |

Always use `currentColor` in the SVG and set the colour from CSS, so one component serves every case. No gradients, outlines, shadows, glows or two-tone versions.

## 4. Wordmark and lockups

- Wordmark: **"gallios"** in lower case, **Instrument Sans 600**, letter-spacing `-0.03em`, colour `--text`. Load only that weight via `next/font/google` in a `lib/fonts.ts` export used by the logo component. The rest of the UI keeps Inter as specified in the redesign brief.
- **Horizontal lockup** (default): mark height = 1.2 × wordmark cap height (in practice mark 28px with 20px text in the top bar; 44px with 30px text on sign-in); gap = 0.35 × mark height; vertically centred.
- **Stacked lockup** (splash, empty states, docs cover): mark above wordmark, centred, gap = 0.15 × mark height.
- **Clear space:** at least one-quarter of the mark's height on every side. Nothing else inside it.
- **Minimum sizes:** mark 16px; horizontal lockup 20px mark height.

## 5. Don'ts

Do not rotate, stretch, recolour outside section 3, add effects, change the stroke weights, swap the branch lengths, put the mark inside a circle, use the full variant below 48px or the small variant above 20px, or set the wordmark in any other font or in capitals.

## 6. What to build

1. **`components/brand/GalliosMark.tsx`**
   - Props: `size: number` (px, default 24), `variant?: "auto" | "full" | "medium" | "small"` (default `"auto"`, which picks by `size` per section 2), `className?`, `title?`.
   - Renders the inline SVG with `stroke="currentColor"`; colour comes from `className` (default `text-accent`).
   - Accessibility: when `title` is given, render `role="img"` + `<title>`; otherwise `aria-hidden="true"` (decorative next to the wordmark).
2. **`components/brand/GalliosLogo.tsx`**
   - Props: `layout?: "horizontal" | "stacked"`, `size?: "sm" | "md" | "lg"` (sm = top bar 28/20px, md = 36/24px, lg = sign-in 44/30px), `href?` (wraps in a Next `Link`), `className?`.
   - Composes `GalliosMark` (aria-hidden) and the wordmark text; the wrapper gets `aria-label="Gallios"` when it is a link.
3. **Static assets in `public/brand/`:** `gallios-mark-full.svg`, `gallios-mark-medium.svg`, `gallios-mark-small.svg` (accent colour baked in), `gallios-mark-white.svg` (full, white), and `gallios-mark-ink.svg` (full, `#111827`). Hard-code the colour in these files since they are used outside the app (slides, docs, README).
4. **App icons (Next.js 14 app-router metadata files):**
   - `app/icon.svg`: the **small** variant in accent on transparent. This is the browser favicon.
   - `app/apple-icon.tsx`: 180×180 `ImageResponse`, accent background, radius handled by iOS, white **full** mark at 60% of the canvas, centred.
   - `app/manifest.ts`: name "Gallios", short name "Gallios", theme colour `#4F46E5`, background `#F8F9FB`; icons at 192 and 512 generated via `app/icon-192.tsx` / `app/icon-512.tsx` style routes or static PNGs; include a `maskable` 512 icon with the mark inside the central 60% safe zone.
   - Remove `app/head.tsx` favicon tags if they duplicate the metadata files.
5. **Replace usages:** find every import of `GallioMark` and every old logo reference (sidebar, top bar, login, loading screens, `head.tsx`). Replace with `GalliosLogo` (where the name shows) or `GalliosMark` (icon-only rail, favicon-like spots). Delete `components/GallioMark.tsx` when nothing imports it.
6. **Placement:**
   - Top bar: `GalliosLogo size="sm"` linking to Home, left of the breadcrumb.
   - Icon rail (collapsed nav): `GalliosMark size={24}` at the top.
   - Sign-in card: `GalliosLogo size="lg"` above "Sign in with your staff account"; no slogan, no background pattern.
   - Empty states and the 404 page: stacked lockup at `md`, in `--text-tertiary` monochrome.
   - PDF exports (credit memo, audit log): `public/brand/gallios-mark-ink.svg` + wordmark in the header.
7. **Decision-flow canvas tie-in:** add `components/icons/SplitIcon.tsx`, a **fork-only** glyph derived from the mark (crossbar + two unequal branches, no arc: `M52 32 H40 L28 21 M40 32 L25 45`, stroke 6, same caps/joins). Use it as the icon inside the lavender category tile on **Split** nodes. Do not put the full logo inside nodes.
8. **Dev gallery:** add a "Brand" section to `/dev/components` showing the three variants at 128, 64, 48, 32, 24, 20 and 16px, the four colour contexts, both lockups, and the Split node icon.

## 7. Acceptance checklist

- [ ] At 16, 20, 24 and 32px the fork is still visible as two branches and the arc does not close up (check screenshots at 1× and 2× device pixel ratio).
- [ ] `size="auto"` switches variants at exactly 20→24 and 40→48px.
- [ ] Favicon shows the small variant in the browser tab; apple-icon and manifest icons render with correct padding.
- [ ] No remaining imports of `GallioMark`; no old logo files referenced.
- [ ] Logo uses `currentColor`; reversed version is correct on accent and ink backgrounds.
- [ ] Wordmark is lower case Instrument Sans 600; no other place in the UI uses Instrument Sans.
- [ ] Screen readers announce "Gallios" once for the lockup, not twice.
- [ ] Split nodes on the canvas use the fork-only glyph, not the logo.

---

**Implementation note (added after the fact, not part of the original brief):** this was implemented in `abl-hackathon` with a few deviations, recorded in `apps/gallio-web/REDESIGN_NOTES.md` and the commit message for `41e290b`: `app/apple-icon.tsx` was dropped entirely (a Next.js/Node-version registration bug — even the minimal documented example never got picked up as a route), and the manifest's 192/512 icons are SVG rather than generated PNGs (no image-rasterization dependency is installed in this repo).

**Update (2026-09-28):** the accent colour briefly diverged to `#533AFD` (the "Rationed Aurora Light" token experiment, adopted in `41e290b` after this brief was first implemented) but has since been reverted back to this document's original `#4F46E5` — see REDESIGN_NOTES.md "Case decision screen rebuild — plan" for why (the approved `gallios-case-decision.html` mockup uses `#4F46E5` throughout, including its own inline copy of this exact logo mark). The logo's colour now matches this document exactly again.
