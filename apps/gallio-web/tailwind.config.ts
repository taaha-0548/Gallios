import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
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
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          subtle: 'var(--accent-subtle)',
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

        // ── Legacy keys — kept only so screens not yet rebuilt in this redesign
        // (tracked in REDESIGN_NOTES.md "Screens not yet migrated") keep resolving
        // to *a* real color instead of breaking outright. Every one of these maps
        // onto the same light-theme tokens above. Delete a legacy key only once
        // grep finds zero remaining consumers of it. Do not use these in new code
        // — use the canonical keys above instead.
        background: 'var(--canvas)',
        foreground: 'var(--text)',
        muted: {
          DEFAULT: 'var(--text-tertiary)',
          foreground: 'var(--muted-foreground)',
        },
        status: {
          pending: 'var(--warning)',
          granted: 'var(--success)',
          denied: 'var(--danger)',
          expired: 'var(--neutral)',
          revoked: 'var(--info)',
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
        sans: ['var(--font-inter)', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        // Data references only (field paths, technical identifiers shown as data —
        // brief §3.2): `bank.salary_credits_6m`, model input hashes. Never for
        // amounts, dates, CNICs or IDs in tables — those are the sans body font
        // with tabular-nums (set globally in globals.css), not mono.
        mono: ['var(--font-jetbrains-mono)', '"SF Mono"', 'Consolas', 'monospace'],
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
        caption: ['12px', { lineHeight: '16px' }],
        body: ['14px', { lineHeight: '20px' }],
        'body-strong': ['14px', { lineHeight: '20px' }],
        'title-sm': ['16px', { lineHeight: '24px' }],
        title: ['20px', { lineHeight: '28px' }],
        figure: ['32px', { lineHeight: '40px', letterSpacing: '-0.02em' }],

        // Deprecated aliases from the pre-redesign scale — kept only for screens
        // not yet rebuilt (see REDESIGN_NOTES.md). Do not use in new code.
        micro: ['12px', { lineHeight: '16px' }],
        md: ['14px', { lineHeight: '20px' }],
        'display-sm': ['16px', { lineHeight: '24px' }],
        display: ['32px', { lineHeight: '40px', letterSpacing: '-0.02em' }],
      },
      borderRadius: {
        // Buttons/inputs/badges use the 8px base; cards/panels/flow nodes use
        // the 10px `--radius-panel` (brief §3.3). Pills use rounded-full
        // directly — no token needed for that.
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
        // Deprecated aliases — see borderRadius note above.
        panel: 'none',
        raised: 'var(--elevation-float)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
