import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'

const versionFileSchema = z.object({ version: z.string().regex(/^\d+(\.\d+){0,3}$/) })

/**
 * 同梱している拡張のバージョン。zip を作っていない環境（ローカル開発など）では null。
 * standalone の server.js も cwd を apps/web にするため、cwd から探せる
 */
export async function readExtensionVersion(
  dir = path.join(process.cwd(), 'public', 'extension'),
): Promise<string | null> {
  let source: string
  try {
    source = await readFile(path.join(dir, 'version.json'), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  return versionFileSchema.parse(JSON.parse(source)).version
}
