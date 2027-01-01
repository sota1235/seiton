import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@seiton/db', '@seiton/shared', '@seiton/queue', '@seiton/github-issues', '@seiton/onepassword'],
  // pg-boss は動的 require を含み、1Password の SDK は WASM をファイルから読むため、バンドルせず外部依存のまま読み込む
  serverExternalPackages: ['pg-boss', '@1password/sdk'],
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
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          // 画面を他サイトの iframe に埋め込んで押させる攻撃（クリックジャッキング）を防ぐ
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
          // 応答の種類をブラウザに推測させない
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // 外部のリンク先に、ID を含むパスを渡さない
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default nextConfig
