import type { SVGProps } from 'react'

// Devin のマーク（3 つの六角形をつないだ形）。公式の SVG は配布されていないため、形をなぞって起こした
export function DevinIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="#191919" aria-hidden="true" {...props}>
      <path d="M7.75 2.6 11.6 4.9v2.2a1.75 1.75 0 0 0 2.65 1.5l2.1-1 3.75 2.15v4.5l-3.75 2.15-2.1-1a1.75 1.75 0 0 0-2.65 1.5v2.2l-3.85 2.3-3.85-2.3v-4.3l3.85-2.25 2 1.2a1.9 1.9 0 1 0 0-3.5l-2 1.2L3.9 9.2V4.9Z" />
    </svg>
  )
}
