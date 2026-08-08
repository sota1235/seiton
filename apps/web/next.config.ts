import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@seiton/db', '@seiton/shared'],
  output: 'standalone',
  // pnpm workspace のルート推論が Docker ビルドコンテキスト（一部パッケージのみコピー）で失敗するため明示指定
  turbopack: {
    root: path.join(__dirname, '../..'),
  },
}

export default nextConfig
