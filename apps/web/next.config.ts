import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@seiton/db', '@seiton/shared'],
  output: 'standalone',
}

export default nextConfig
