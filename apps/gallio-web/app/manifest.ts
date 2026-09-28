// apps/gallio-web/app/manifest.ts — Web App Manifest (Next.js metadata file
// convention). Icons reference the same SVG mark assets used elsewhere
// rather than generated PNGs: this app has no image-rasterization
// dependency (no sharp) installed, and a scalable-vector manifest icon is a
// well-supported alternative to fixed-size PNGs for a PWA install prompt.
import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Gallios',
    short_name: 'Gallios',
    description: 'Credit decisioning and underwriting workspace',
    start_url: '/',
    display: 'standalone',
    background_color: '#F8F9FB',
    theme_color: '#533AFD',
    icons: [
      {
        src: '/brand/gallios-icon-maskable.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
      {
        src: '/brand/gallios-icon-maskable.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  };
}
