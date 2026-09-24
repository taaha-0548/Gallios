import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--bg)',
        surface: 'var(--surface)',
        border: 'var(--border)',
        accent: {
          DEFAULT: 'var(--accent)',
          foreground: 'var(--accent-foreground)',
        },
        foreground: 'var(--text)',
        muted: {
          DEFAULT: 'var(--text-muted)',
          foreground: 'var(--muted-foreground)',
        },
        status: {
          pending: 'var(--status-pending)',
          granted: 'var(--status-granted)',
          denied: 'var(--status-denied)',
          expired: 'var(--status-expired)',
          revoked: 'var(--status-revoked)',
        },
        // Alias layer for shadcn/ui generated primitives (button, badge, dialog,
        // alert-dialog, sheet, dropdown-menu, form, sonner) — see globals.css
        // for the underlying --primary/--secondary/etc. custom properties.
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
        sans: ['var(--font-public-sans)', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['var(--font-geist-mono)', '"SF Mono"', 'Consolas', 'monospace'],
      },
      // A deliberate, named scale — not ad hoc px values scattered per
      // component. Uses non-colliding custom keys (not xs/sm/base/lg/xl,
      // which shadcn's own components/ui/* files depend on for their
      // default sizing) so this doesn't silently resize shadcn internals.
      fontSize: {
        micro: ['11px', { lineHeight: '1.4' }],       // eyebrows, captions, secondary metadata
        body: ['13px', { lineHeight: '1.5' }],         // default body/secondary text
        md: ['15px', { lineHeight: '1.4' }],           // primary text, page H1s, identity
        'display-sm': ['20px', { lineHeight: '1.25', letterSpacing: '-0.005em' }],
        display: ['32px', { lineHeight: '1.1', letterSpacing: '-0.01em' }], // one focal hero number per page
      },
      borderRadius: {
        // Deliberate scale off a single --radius token (10px): sharper on dense
        // elements (inputs, table containers), the base value on cards/panels,
        // softer still on dialogs/popovers — not one flat radius everywhere.
        sm: 'calc(var(--radius) - 4px)',
        DEFAULT: 'calc(var(--radius) - 2px)',
        md: 'calc(var(--radius) - 2px)',
        lg: 'var(--radius)',
        xl: 'calc(var(--radius) + 4px)',
      },
      boxShadow: {
        panel: 'var(--elevation-sm)',
        raised: 'var(--elevation-md)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
