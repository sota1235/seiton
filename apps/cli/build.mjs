import { build } from 'esbuild'
import { chmod, rm } from 'node:fs/promises'

// 公開物に workspace:* の依存を残さないよう @seiton/shared だけを取り込み、
// npm から取得できる依存は package.json の dependencies のまま残す
await rm('dist', { recursive: true, force: true })
await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: ['@modelcontextprotocol/server', '@napi-rs/keyring', 'commander', 'zod'],
  banner: { js: '#!/usr/bin/env node' },
})
await chmod('dist/index.js', 0o755)
