import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(path.resolve(__dirname, '../../app/globals.css'), 'utf8')

/** `--name: H S% L%` を sRGB（0〜1）にする */
function token(name: string): [number, number, number] {
  const match = css.match(new RegExp(`--${name}: ([\\d.]+) ([\\d.]+)% ([\\d.]+)%;`))
  if (!match) throw new Error(`トークン --${name} がありません`)
  const [h, s, l] = [Number(match[1]), Number(match[2]) / 100, Number(match[3]) / 100]
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [channel(0), channel(8), channel(4)]
}

function luminance(rgb: [number, number, number]) {
  const [r, g, b] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [x, y] = [luminance(token(a)), luminance(token(b))]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

describe('色のトークン', () => {
  it.each([
    ['foreground', 'background'],
    ['foreground', 'muted'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'muted'],
    ['primary-foreground', 'primary'],
    ['link', 'background'],
    ['foreground', 'page'],
    ['muted-foreground', 'page'],
    ['link', 'page'],
    ['sidebar-foreground', 'sidebar'],
    ['danger', 'background'],
    ['danger', 'danger-subtle'],
    ['danger-foreground', 'danger'],
    ['warning', 'warning-subtle'],
    ['success', 'success-subtle'],
    ['info', 'info-subtle'],
  ])('%s は %s の上で読める（WCAG AA の 4.5:1 以上）', (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ['input', 'page'],
    ['input', 'background'],
    ['sidebar-accent', 'sidebar'],
  ])('%s は %s の上で見分けられる（WCAG AA の 3:1 以上）', (part, background) => {
    expect(contrast(part, background)).toBeGreaterThanOrEqual(3)
  })
})
