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
    ['Notion', `ntn_${random(46)}`],
    ['Notion（旧形式）', `secret_${random(43)}`],
    ['Google', `AIza${random(35)}`],
    ['1Password', `ops_eyJ${random(60)}`],
    ...['at', 'rt'].map((kind) => [`seiton（${kind}）`, `seiton_${kind}_${random(43)}`]),
    ...['o', 'u', 's', 'r'].map((kind) => [`GitHub（gh${kind}）`, `gh${kind}_${random(36)}`]),
    ['Stripe（制限付き）', `rk_live_${random(24)}`],
    ...['a', 'p', 'r', 's'].map((kind) => [`Slack（xox${kind}）`, `xox${kind}-${'1'.repeat(12)}-${random(24)}`]),
    ...['', 'RSA ', 'EC ', 'OPENSSH ', 'ENCRYPTED '].map((kind) => [
      `秘密鍵（${kind.trim() || 'PKCS#8'}）`,
      `-----BEGIN ${kind}${'PRIVATE'} KEY-----`,
    ]),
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
    'secret_manager_accessor_for_production_deployment',
    `GITHUB_TOKEN=ghp_${'x'.repeat(36)}`,
    `ANTHROPIC_API_KEY=sk-ant-api03-${'X'.repeat(24)}`,
    '-----BEGIN PUBLIC KEY-----',
    '-----BEGIN CERTIFICATE-----',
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

  it.each([
    ['sk- の繰り返し', 'sk-'],
    ['sk- と短い英数字の繰り返し', 'sk-aaaaaaaaaaaaaaa-'],
    ['seiton_pat_ の繰り返し', 'seiton_pat_ '],
    ['秘密鍵の書き出しの繰り返し', '-----BEGIN A '],
  ])('長い入力でも、長さに比例した時間で終わる: %s', (_label, part) => {
    // 以前の sk- の正規表現は、この 10 分の 1 の長さ（100 KB）でも約 12 秒かかった
    const text = part.repeat(Math.ceil(1_000_000 / part.length))
    const startedAt = performance.now()
    expect(containsSecretValue(text)).toBe(false)
    expect(performance.now() - startedAt).toBeLessThan(2000)
  })

  it('sk- の値の判定は、1 つの正規表現で書いたときと変わらない', () => {
    // 修正前の実装。短い入力でだけ使う
    const reference = (text: string) =>
      [...text.matchAll(/(?<![A-Za-z0-9])sk-[\w-]*[A-Za-z0-9]{16}/g)].some(([match]) => !/x{8}/i.test(match))
    // 5 個までのすべての並べ方を調べる
    const parts = ['sk-', '-', '_', ' ', 'a', 'x'.repeat(8), 'aB3dE6gH', 'aB3dE6gH9kaB3dE6', '値']
    let texts = ['']
    let detected = 0
    const differing: string[] = []
    for (let length = 1; length <= 5; length++) {
      texts = texts.flatMap((text) => parts.map((part) => text + part))
      for (const text of texts) {
        const expected = reference(text)
        if (expected) detected++
        if (containsSecretValue(text) !== expected) differing.push(text)
      }
    }
    expect(differing).toEqual([])
    // 値とみなす入力も十分に含まれている
    expect(detected).toBeGreaterThan(1000)
  })
})
