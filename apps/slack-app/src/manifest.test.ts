import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SLACK_EVENTS_PATH } from './app'

/**
 * manifest の中で slack-app の URL を表す部分。運用者のワークフローが、ここを自分の URL に置き換える
 * （docs/guides/self-hosting/examples/deploy-slack-manifest.yml）
 */
const PLACEHOLDER_ORIGIN = 'https://slack-app.example.com'

interface Manifest {
  settings: {
    interactivity: { is_enabled: boolean; request_url: string }
    socket_mode_enabled: boolean
    token_rotation_enabled: boolean
  }
}

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')) as Manifest

function collectUrls(value: unknown): string[] {
  if (typeof value === 'string') return /^https?:\/\//.test(value) ? [value] : []
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(collectUrls)
  return []
}

describe('manifest.json', () => {
  it('Request URL のパスは、slack-app が待ち受けるパスと同じ', () => {
    expect(manifest.settings.interactivity.is_enabled).toBe(true)
    expect(new URL(manifest.settings.interactivity.request_url).pathname).toBe(SLACK_EVENTS_PATH)
  })

  it('URL はすべて、置き換えの対象になるオリジンで始まる', () => {
    const urls = collectUrls(manifest)

    expect(urls).not.toHaveLength(0)
    for (const url of urls) {
      expect(new URL(url).origin).toBe(PLACEHOLDER_ORIGIN)
    }
  })

  it('Socket Mode を使わない（slack-app は HTTP で受ける）', () => {
    expect(manifest.settings.socket_mode_enabled).toBe(false)
  })

  it('トークンのローテーションを使わない（SLACK_BOT_TOKEN が 12 時間で切れるようになり、元に戻せない）', () => {
    expect(manifest.settings.token_rotation_enabled).toBe(false)
  })
})
