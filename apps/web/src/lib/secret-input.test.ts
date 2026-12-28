import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { secretInputResponse } from './secret-input'

const API_DIR = path.resolve(__dirname, '../app/api')

/** ボディを直接読むが、自由に書ける文章を受け取らないため検査しないルート */
const UNCHECKED_ROUTES = [
  // 1 回限りのコードと PKCE の code_verifier だけを受け取る
  'cli/auth/exchange/route.ts',
  // リフレッシュトークンだけを受け取る。照合にだけ使い、保存しない
  'cli/auth/refresh/route.ts',
  'cli/auth/revoke/route.ts',
  // 同期対象の ID と状態だけを受け取る
  'integrations/[id]/onepassword/sync-targets/route.ts',
]

/** 値を受け取ってよいルート。認証情報の登録以外を追加しないこと */
const SECRET_ROUTES = ['integrations/[id]/credential/route.ts', 'integrations/route.ts']

const routes = fs
  .readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('route.ts'))
  .map((file) => ({ file, source: fs.readFileSync(path.join(API_DIR, file), 'utf8') }))

describe('secretInputResponse', () => {
  it('オブジェクト以外のボディも調べる', () => {
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`
    expect(secretInputResponse([secret])?.status).toBe(400)
    expect(secretInputResponse(null)).toBeNull()
  })

  it('入れ子の中の長い文字列でも、すぐに調べ終える', () => {
    // 上限のない項目（permissions.details など）に長い文字列を送って、サーバーを止められないこと
    const body = { permissions: { source: 'manual', details: { note: 'sk-'.repeat(300_000) } } }
    const startedAt = performance.now()
    expect(secretInputResponse(body)).toBeNull()
    expect(performance.now() - startedAt).toBeLessThan(2000)
  })

  it('ボディを直接読むルートは、自分で検査している', () => {
    const unchecked = routes
      .filter(({ source }) => /\breq(uest)?\.json\(\)|\breadJsonBody\(/.test(source))
      .filter(({ source }) => !source.includes('secretInputResponse('))
      .map(({ file }) => file)
    expect(unchecked.sort()).toEqual(UNCHECKED_ROUTES)
  })

  it('値を受け取れるのは、認証情報を登録するルートだけ', () => {
    const accepting = routes.filter(({ source }) => source.includes('secretFields')).map(({ file }) => file)
    expect(accepting.sort()).toEqual(SECRET_ROUTES)
  })
})
