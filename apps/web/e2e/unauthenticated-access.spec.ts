import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

/**
 * 未ログインの人が、公開していないページを開けないことを、すべてのページと API で確かめる。
 * 一覧はファイルから作るので、ページを足せば自動で対象になる。
 * 入口の判定そのものの証明は formal/Seiton/PageAccess.lean にある
 */
const APP_DIR = path.resolve(__dirname, '../src/app')

/** 未ログインで開けるもの。増やすときは、誰に見られてもよい内容かを確かめる */
const PUBLIC_ROUTES = [
  '/api/auth/[...nextauth]',
  // CLI のログイン。コードと PKCE で認証する
  '/api/cli/auth/exchange',
  // CLI の更新とログアウト。リフレッシュトークンで認証する
  '/api/cli/auth/refresh',
  '/api/cli/auth/revoke',
  '/api/health',
  '/docs',
  '/docs/[...slug]',
  '/login',
]
/** 入口は通すが、共有シークレットがなければ API が 401 を返す */
const INTERNAL_API_PREFIX = '/api/internal/'
/** Chrome 拡張用。ログイン画面へは送らず、API が 401 を返す（拡張は転送を認証切れと見分けられない） */
const EXTENSION_API_PREFIX = '/api/extension/'
/** @seiton/shared の DEFAULT_EXTENSION_ID（Playwright は同パッケージを実行時に読み込めない） */
const EXTENSION_HEADERS = {
  'x-seiton-client': 'extension',
  Origin: 'chrome-extension://ooekohaokclpmkoofgilidblkdekfceb',
}

const routes = fs
  .readdirSync(APP_DIR, { recursive: true, encoding: 'utf8' })
  .filter((file) => /^(page|route)\.[jt]sx?$/.test(path.basename(file)))
  .map((file) => {
    const segments = path.dirname(file).split(path.sep)
    // (dashboard) のようなグループは URL に出ない
    return `/${segments.filter((segment) => segment !== '.' && !/^\(.+\)$/.test(segment)).join('/')}`
  })
  .sort()

const toUrl = (route: string) => route.replace(/\[[^\]]+\]/g, 'x')
const isInternalApi = (route: string) => route.startsWith(INTERNAL_API_PREFIX)
const isExtensionApi = (route: string) => route.startsWith(EXTENSION_API_PREFIX)
/** Internal API が公開しているメソッド。GET で決め打ちすると、POST だけの API は 405 になり認証を確かめられない */
const exportedMethods = (route: string) => {
  const source = fs.readFileSync(path.join(APP_DIR, route, 'route.ts'), 'utf8')
  return [...source.matchAll(/^export const (GET|POST|PUT|PATCH|DELETE)\b/gm)].map((match) => match[1]!)
}
const isApi = (route: string) => route.startsWith('/api/')

const protectedRoutes = routes.filter((route) => !PUBLIC_ROUTES.includes(route) && !isInternalApi(route) && !isExtensionApi(route))
const protectedPages = protectedRoutes.filter((route) => !isApi(route))

test.describe('未ログインでのアクセス', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('公開しているルートの一覧が、実在するルートと合っている', () => {
    expect(routes).toEqual(expect.arrayContaining(PUBLIC_ROUTES))
    expect(protectedPages).toEqual(expect.arrayContaining(['/', '/inbox', '/inventory/[nhiId]', '/cli/authorize']))
  })

  for (const route of protectedRoutes) {
    test(`${route} はログイン画面へ送る`, async ({ request }) => {
      const res = await request.get(toUrl(route), { maxRedirects: 0 })

      expect(res.status()).toBe(307)
      expect(new URL(res.headers()['location']!, 'http://localhost').pathname).toBe('/login')
      // 転送と一緒に、画面の中身を返していないこと
      expect(await res.text()).not.toContain('<html')
    })
  }

  for (const route of routes.filter(isInternalApi)) {
    test(`${route} はシークレットがなければ何も返さない`, async ({ request }) => {
      const methods = exportedMethods(route)
      expect(methods).not.toEqual([])
      for (const method of methods) {
        const res = await request.fetch(toUrl(route), { method, maxRedirects: 0 })

        expect(res.status(), method).toBe(401)
      }
    })
  }

  for (const route of routes.filter(isExtensionApi)) {
    test(`${route} は拡張からの呼び出しでも、ログインしていなければ何も返さない`, async ({ request }) => {
      const methods = exportedMethods(route)
      expect(methods).not.toEqual([])
      for (const method of methods) {
        const res = await request.fetch(toUrl(route), {
          method,
          maxRedirects: 0,
          headers: { ...EXTENSION_HEADERS, 'Content-Type': 'application/json' },
        })

        expect(res.status(), method).toBe(401)
      }
    })
  }

  const DISGUISES: { name: string; headers: Record<string, string> }[] = [
    { name: '偽のセッション', headers: { Cookie: 'authjs.session-token=forged' } },
    { name: '偽の API トークン', headers: { Authorization: `Bearer seiton_pat_${'a'.repeat(43)}` } },
    { name: '画面遷移用のデータの要求', headers: { RSC: '1' } },
    // Next.js の過去の脆弱性（CVE-2025-29927）で、入口の判定を飛ばせたヘッダ
    {
      name: '入口の判定を飛ばすヘッダ',
      headers: { 'x-middleware-subrequest': ['src/middleware', 'src/proxy'].flatMap((name) => Array(5).fill(name)).join(':') },
    },
  ]
  for (const { name, headers } of DISGUISES) {
    test(`${name}を付けても、どのページも開けない`, async ({ request }) => {
      for (const route of protectedPages) {
        const res = await request.get(toUrl(route), { maxRedirects: 0, headers })

        expect(res.status(), route).toBe(307)
        expect(new URL(res.headers()['location']!, 'http://localhost').pathname, route).toBe('/login')
      }
    })
  }
})
