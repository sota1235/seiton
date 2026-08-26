import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@seiton/db', '@seiton/shared', '@seiton/queue'],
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
}

export default nextConfig
