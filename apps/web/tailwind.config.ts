import type { Config } from 'tailwindcss'

/** globals.css の色。`bg-primary/90` のような透明度の指定も使える */
const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/**/*.stories.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        border: token('border'),
        input: token('input'),
        page: token('page'),
        background: token('background'),
        foreground: token('foreground'),
        link: token('link'),
        primary: { DEFAULT: token('primary'), foreground: token('primary-foreground') },
        muted: { DEFAULT: token('muted'), foreground: token('muted-foreground') },
        sidebar: {
          DEFAULT: token('sidebar'),
          foreground: token('sidebar-foreground'),
          accent: token('sidebar-accent'),
        },
        danger: {
          DEFAULT: token('danger'),
          foreground: token('danger-foreground'),
          subtle: token('danger-subtle'),
          border: token('danger-border'),
        },
        warning: { DEFAULT: token('warning'), subtle: token('warning-subtle'), border: token('warning-border') },
        success: { DEFAULT: token('success'), subtle: token('success-subtle'), border: token('success-border') },
        info: { DEFAULT: token('info'), subtle: token('info-subtle'), border: token('info-border') },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [],
}

export default config
