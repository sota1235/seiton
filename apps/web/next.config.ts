import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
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
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        // CLI の承認画面を他サイトの iframe に埋め込んで押させる攻撃（クリックジャッキング）を防ぐ
        source: '/cli/authorize',
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }],
      },
    ]
  },
}

export default nextConfig
