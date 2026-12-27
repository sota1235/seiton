import { describe, expect, it } from 'vitest'
import { containsSecretValue } from './secret-value'

// 本物の値と間違われないよう、実行時に組み立てる
const random = (length: number) => 'aB3dE6gH9k'.repeat(10).slice(0, length)

describe('containsSecretValue', () => {
  it.each([
    ['seiton', `seiton_pat_${random(43)}`],
    ['OpenAI', `sk-proj-${random(48)}`],
    ['Anthropic', `sk-ant-api03-${random(20)}_${random(20)}-${random(20)}`],
    ['Stripe', `sk_live_${random(24)}`],
    ['GitHub', `ghp_${random(36)}`],
    ['GitHub（fine-grained）', `github_pat_${random(22)}_${random(59)}`],
    ['GitLab', `glpat-${random(20)}`],
    ['Slack', `xoxb-${'1'.repeat(12)}-${random(24)}`],
    ['npm', `npm_${random(36)}`],
    ['Google', `AIza${random(35)}`],
    ['1Password', `ops_eyJ${random(60)}`],
    ['秘密鍵', ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ')],
  ])('%s の値を、文章の途中でも見つける', (_label, secret) => {
    for (const text of [secret, `# メモ\n値は${secret}です`, `API_KEY=${secret}`, `https://user:${secret}@example.com`]) {
      expect(containsSecretValue(text)).toBe(true)
    }
  })

  it.each([
    '',
    'ghp_ で始まる GitHub の PAT。末尾は ab12',
    'sk-ant-... の代わりに sk-learn-classification-pipeline-production で使う',
    'task-0123456789abcdef0123456789abcdef',
    'owner/repo:GITHUB_PAT_FOR_PRODUCTION_DEPLOYMENT',
    `AKIA${'A1'.repeat(8)}`,
    'npm_config_registry',
    `GITHUB_TOKEN=ghp_${'x'.repeat(36)}`,
    `ANTHROPIC_API_KEY=sk-ant-api03-${'X'.repeat(24)}`,
    '3f2b8c1e-7a4d-4e6f-9b0a-1c2d3e4f5a6b',
  ])('説明文や ID は拒否しない: %s', (text) => {
    expect(containsSecretValue(text)).toBe(false)
  })

  it('伏せ字と並んでいても、本物の値は見つける', () => {
    expect(containsSecretValue(`例: ghp_${'x'.repeat(36)}\n今の値: ghp_${random(36)}`)).toBe(true)
  })

  it('続けて呼んでも結果が変わらない', () => {
    const text = `ghp_${random(36)}`
    expect([containsSecretValue(text), containsSecretValue(text)]).toEqual([true, true])
  })
})
