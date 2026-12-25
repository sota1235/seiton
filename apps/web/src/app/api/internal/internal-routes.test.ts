import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * /api/internal/ 配下はセッションによる保護（proxy.ts の matcher）の対象外で、
 * 認証は各ルートが withInternalAuth で行う。包み忘れたルートは誰でも呼べてしまうため、
 * このディレクトリの route.ts がすべて withInternalAuth を通していることを確かめる。
 */

const INTERNAL_API_DIR = __dirname
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']

function findRouteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) return findRouteFiles(fullPath)
    return /^route\.tsx?$/.test(entry.name) ? [fullPath] : []
  })
}

const routeFiles = findRouteFiles(INTERNAL_API_DIR).map((file) => ({
  name: path.relative(INTERNAL_API_DIR, file),
  source: readFileSync(file, 'utf8'),
}))

describe('/api/internal/ 配下のルート', () => {
  it('検査対象のルートが見つかる', () => {
    // ディレクトリ構成が変わって検査が空振りしていないことの確認
    expect(routeFiles.length).toBeGreaterThan(0)
    expect(routeFiles.map((file) => file.name)).toContain('teams/route.ts')
  })

  describe.each(routeFiles)('$name', ({ source }) => {
    // `export const GET = ...` / `export async function GET` / `export function GET` / `export { GET }`
    const exportedHandlers = HTTP_METHODS.filter((method) =>
      new RegExp(`export\\s+(?:const|let|var|async\\s+function|function)\\s+${method}\\b|export\\s*\\{[^}]*\\b${method}\\b`).test(source),
    )

    it('HTTP メソッドのハンドラを 1 つ以上公開している', () => {
      expect(exportedHandlers.length).toBeGreaterThan(0)
    })

    it('公開しているハンドラはすべて withInternalAuth で包まれている', () => {
      for (const method of exportedHandlers) {
        expect(source, `${method} が withInternalAuth で包まれていません`).toMatch(
          new RegExp(`export\\s+const\\s+${method}\\s*=\\s*withInternalAuth\\(`),
        )
      }
    })

    it('セッション用の認証（withAuth）や未認証のハンドラを混ぜていない', () => {
      expect(source).toMatch(/import\s*\{[^}]*\bwithInternalAuth\b[^}]*\}\s*from\s*'@\/lib\/internal-api-auth'/)
      expect(source).not.toMatch(/from\s*'@\/lib\/api-auth'/)
    })

    it('操作対象の組織をリクエストから読み取っていない', () => {
      // 組織は withInternalAuth がサーバー側の設定から渡す。ヘッダやボディから取ると呼び出し側が選べてしまう
      expect(source).not.toMatch(/x-organization-id/i)
      expect(source).not.toMatch(/body\.organizationId|searchParams\.get\(['"]organization/i)
    })
  })
})
