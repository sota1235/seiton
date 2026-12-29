import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../../', import.meta.url))

async function bundledSharedFiles(): Promise<string[]> {
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['apps/cli/src/index.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    external: ['@modelcontextprotocol/server', '@napi-rs/keyring', 'commander', 'zod'],
    write: false,
    metafile: true,
  })
  return Object.keys(result.metafile.inputs)
    .filter((path) => path.startsWith('packages/'))
    .sort()
}

// 書き忘れると、共有のコードだけを直したときに CLI のリリース PR も変更履歴も作られない
describe('CLI のリリース対象のファイル', () => {
  it.each(['.github/labeler.yml', '.github/workflows/tagpr-cli.yml'])(
    '%s に、公開物に含まれる共有のファイルが過不足なく書かれている',
    async (config) => {
      const listed = [...readFileSync(root + config, 'utf8').matchAll(/^ *- '(packages\/[^']+)'$/gm)]
        .map((match) => match[1])
        .sort()

      expect(listed).toEqual(await bundledSharedFiles())
    },
  )
})
