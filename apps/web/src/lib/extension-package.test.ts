import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readExtensionVersion } from './extension-package'

describe('readExtensionVersion', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'extension-package-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('zip と一緒に書き出したバージョンを返す', async () => {
    await writeFile(path.join(dir, 'version.json'), '{"version":"0.0.10"}\n')
    await expect(readExtensionVersion(dir)).resolves.toBe('0.0.10')
  })

  it('zip を作っていなければ null を返す', async () => {
    await expect(readExtensionVersion(dir)).resolves.toBeNull()
  })

  it('バージョンの形でない値は、そのまま返さず失敗する', async () => {
    await writeFile(path.join(dir, 'version.json'), '{"version":"latest"}')
    await expect(readExtensionVersion(dir)).rejects.toThrow()
  })
})
