import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Global motion curve from the Rationed Aurora Light system — governs
      // every bare `transition-colors`/`transition-all` (no arbitrary
      // duration/ease suffix) app-wide: button hovers, link color shifts,
      // nav active-state changes.
      // Named fixed sizes from the approved case-decision mockup (path-node
      // width, right-rail width, bar heights, the reason-bar track).
      spacing: {
        node: '186px',
        aside: '400px',
        'reason-track': '241px',
        'reason-half': '120px',
        'reason-value': '44px',
        'dbr-label': '170px',
        'dbr-value': '72px',
        'bar-lg': '22px',
        'bar-sm': '10px',
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.25, 1, 0.5, 1)',
      },
      transitionDuration: {
        DEFAULT: '300ms',
      },
      colors: {
        // ── Canonical light-theme tokens (brief §3.1) — use these in all new code. ──
        canvas: 'var(--canvas)',
        'canvas-dots': 'var(--canvas-dots)',
        surface: {
          DEFAULT: 'var(--surface)',
          muted: 'var(--surface-muted)',
        },
        border: {
          DEFAULT: 'var(--border)',
          strong: 'var(--border-strong)',
        },
        line: 'var(--line)',
        text: {
          DEFAULT: 'var(--text)',
          secondary: 'var(--text-secondary)',
          tertiary: 'var(--text-tertiary)',
          quaternary: 'var(--text-quaternary)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          subtle: 'var(--accent-subtle)',
          muted: 'var(--accent-muted)',
          text: 'var(--accent-text)',
          // shadcn alias layer's `accent-foreground` still resolves through here.
          foreground: 'var(--accent-foreground)',
        },
        success: { DEFAULT: 'var(--success)', bg: 'var(--success-bg)' },
        warning: { DEFAULT: 'var(--warning)', bg: 'var(--warning-bg)' },
        danger: { DEFAULT: 'var(--danger)', bg: 'var(--danger-bg)' },
        info: { DEFAULT: 'var(--info)', bg: 'var(--info-bg)' },
        neutral: { DEFAULT: 'var(--neutral)', bg: 'var(--neutral-bg)' },
        category: {
          data: { tint: 'var(--category-data-tint)', ink: 'var(--category-data-ink)' },
          calc: { tint: 'var(--category-calc-tint)', ink: 'var(--category-calc-ink)' },
          split: { tint: 'var(--category-split-tint)', ink: 'var(--category-split-ink)' },
          model: { tint: 'var(--category-model-tint)', ink: 'var(--category-model-ink)' },
          check: { tint: 'var(--category-check-tint)', ink: 'var(--category-check-ink)' },
          manual: { tint: 'var(--category-manual-tint)', ink: 'var(--category-manual-ink)' },
        },

        // `background`/`foreground`/`muted` started in Phase 1 as a transitional
        // shim for screens not yet rebuilt, but every screen has been rebuilt as
        // of Phase 7 — what's left using them now (confirmed by grep, Phase 8)
        // is the shadcn-generated primitives themselves (button.tsx bg-background,
        // badge.tsx/table.tsx/sheet.tsx text-foreground, every ui/*.tsx's
        // bg-muted/text-muted-foreground hover states). These three keys are
        // therefore permanent baseline plumbing, not legacy debt — do not remove
        // them without also editing every components/ui/*.tsx consumer.
        // `status.*` (the other half of Phase 1's transitional shim) had zero
        // remaining consumers by Phase 8 and was removed outright.
        background: 'var(--canvas)',
        foreground: 'var(--text)',
        muted: {
          DEFAULT: 'var(--text-tertiary)',
          foreground: 'var(--muted-foreground)',
        },

        // shadcn/ui generated-primitive alias layer (button, badge, dialog,
        // alert-dialog, sheet, dropdown-menu, form, sonner) — see globals.css
        // for the underlying custom properties. Unchanged by this redesign;
        // only the values they point at changed.
        primary: {
          DEFAULT: 'var(--primary)',
          foreground: 'var(--primary-foreground)',
        },
        secondary: {
          DEFAULT: 'var(--secondary)',
          foreground: 'var(--secondary-foreground)',
        },
        destructive: {
          DEFAULT: 'var(--destructive)',
          foreground: 'var(--destructive-foreground)',
        },
        popover: {
          DEFAULT: 'var(--popover)',
          foreground: 'var(--popover-foreground)',
        },
        ring: 'var(--ring)',
        input: 'var(--input)',
      },
      fontFamily: {
        sans: ['var(--font-ibm-plex-sans)', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        // Data references only (field paths, technical identifiers shown as data —
        // brief §3.2): `bank.salary_credits_6m`, model input hashes. Never for
        // amounts, dates, CNICs or IDs in tables — those are the sans body font
        // with tabular-nums (set globally in globals.css), not mono.
        mono: ['var(--font-ibm-plex-mono)', '"SF Mono"', 'Consolas', 'monospace'],
        // Optional Urdu sub-label under intake fields and the Urdu explanation
        // toggle only — wrap content in <span lang="ur" dir="rtl"> (brief §3.2).
        urdu: ['var(--font-noto-nastaliq-urdu)', 'serif'],
      },
      // The only sizes allowed (brief §3.2) — arbitrary text-[Npx] is banned by
      // tooling/scripts/check-arbitrary-font-sizes.mjs (run via `pnpm --filter
      // gallio-web check:font-sizes`; see REDESIGN_NOTES.md for the current
      // violation count and the phase each is scheduled to be cleared in).
      // "-strong" is a size+leading pair only — Tailwind's fontSize theme can't
      // carry font-weight, so pair text-body-strong with font-medium explicitly.
      fontSize: {
        // Reverted 2026-09-28 to the brief's original 12/14/14/16/20/32 scale
        // (the two-notch shrink from post-Phase-8 user feedback is superseded
        // by the approved gallios-case-decision.html mockup, which matches
        // these original sizes exactly). Two new tiers added because the
        // mockup uses two sizes the original scale never had: the applicant
        // name (22/30) and small KPI figures like "Rs 23,869" (18/24) — both
        // sit between existing tiers rather than replacing them. A third new
        // tier, 'section-subtitle' (13/18), covers the small muted line under
        // every card's h3 ("Effect of each factor...", "Evaluated against
        // policy v1.3...") — a size the original scale also never had.
        caption: ['12px', { lineHeight: '16px' }],
        'section-subtitle': ['13px', { lineHeight: '18px' }],
        body: ['14px', { lineHeight: '20px' }],
        'body-strong': ['14px', { lineHeight: '20px' }],
        'title-sm': ['16px', { lineHeight: '24px' }],
        title: ['20px', { lineHeight: '28px' }],
        'title-lg': ['22px', { lineHeight: '30px' }],
        'figure-sm': ['18px', { lineHeight: '24px' }],
        figure: ['32px', { lineHeight: '40px', letterSpacing: '-0.02em' }],
      },
      borderWidth: {
        thin: '1.5px',
      },
      borderRadius: {
        // Buttons/inputs/badges use the 8px base; cards/panels/flow nodes use
        // the 10px `--radius-panel` (brief §3.3). Pills use rounded-full
        // directly — no token needed for that.
        chip: '4px',
        sm: '6px',
        DEFAULT: 'var(--radius)',
        md: 'var(--radius)',
        lg: 'var(--radius-panel)',
        xl: 'calc(var(--radius-panel) + 4px)',
      },
      boxShadow: {
        // Cards/panels/flow nodes: hairline border + a very soft shadow.
        // Popovers/dropdowns/dialogs/floating canvas controls: a stronger one.
        // Neither is a heavy drop shadow — see brief §3.3.
        node: 'var(--elevation-node)',
        float: 'var(--elevation-float)',
        // `raised` is the same value as `float` under an older name — kept
        // because every shadcn-generated primitive (alert-dialog, dialog,
        // dropdown-menu) uses shadow-raised directly; not legacy debt, same
        // status as background/foreground/muted above. `panel` (the old
        // "no shadow, just a border" alias) had zero remaining consumers by
        // Phase 8 and was removed.
        raised: 'var(--elevation-float)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
