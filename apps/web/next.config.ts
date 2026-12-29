import path from 'node:path'
import type { NextConfig } from 'next'
import { securityHeaders } from './src/lib/security-headers'

const nextConfig: NextConfig = {
  // 使っているフレームワークを X-Powered-By で知らせない
  poweredByHeader: false,
  transpilePackages: ['@seiton/db', '@seiton/shared', '@seiton/queue', '@seiton/github-issues'],
  // pg-boss は動的 require を含むためバンドルせず外部依存のまま読み込む
  serverExternalPackages: ['pg-boss'],
  output: 'standalone',
  // pnpm workspace のルート推論が Docker ビルドコンテキスト（一部パッケージのみコピー）で失敗するため明示指定
  turbopack: {
    root: path.join(__dirname, '../..'),
  },
  // ユーザー向けドキュメント（content/docs/）は fs で読むため、standalone 出力の
  // ファイルトレースに明示的に含める（自動トレースは動的パスの fs 読み込みを拾えない）
  outputFileTracingIncludes: {
    '/docs': ['./content/docs/**/*'],
    '/docs/[...slug]': ['./content/docs/**/*'],
  },
  // 社内向けツールのため検索エンジンにインデックスさせない。
  // HTML 以外（API・ファイル等）も対象にするため meta タグに加えてヘッダーでも指定する。
  // robots.txt の Disallow はクロール自体を止めて noindex が読まれなくなるため使わない
  //
  // あわせて、すべてのレスポンスにセキュリティ関連のヘッダー（CSP・HSTS など）を付ける。
  // 内容と理由は src/lib/security-headers.ts を参照
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          ...securityHeaders({ isDevelopment: process.env.NODE_ENV === 'development' }),
        ],
      },
    ]
  },
}

export default nextConfig
