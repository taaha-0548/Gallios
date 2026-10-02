import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// tailwind-merge only knows Tailwind's built-in font sizes. Without this it
// reads our custom ones (text-caption, text-title, ...) as text *colours*, so
// `cn('text-title', 'text-text-tertiary')` silently drops the size. Keep this
// list in step with fontSize in tailwind.config.ts.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "caption",
            "section-subtitle",
            "body",
            "body-strong",
            "title-sm",
            "title",
            "title-lg",
            "figure-sm",
            "figure",
          ],
        },
      ],
      // Same story for our custom 1.5px border width (borderWidth.thin).
      "border-w": [{ border: ["thin"] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
