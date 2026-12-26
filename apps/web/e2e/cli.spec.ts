import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_BASE_URL, E2E_ORG } from './env'
import { createServiceFixture, uniqueName } from './helpers'

// apps/cli を実際のサーバーに対して実行し、API と CLI の食い違いを検知する

const CLI_DIR = path.resolve(process.cwd(), '../cli')
const TSX = createRequire(path.join(CLI_DIR, 'package.json')).resolve('tsx/cli')

function startCli(configDir: string, ...argv: string[]) {
  const child = spawn(process.execPath, [TSX, path.join(CLI_DIR, 'src/index.ts'), ...argv], {
    env: { PATH: process.env.PATH, NODE_ENV: 'test', SEITON_CONFIG_DIR: configDir, SEITON_BASE_URL: E2E_BASE_URL },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output = { stdout: '', stderr: '' }
  child.stdout.on('data', (chunk) => (output.stdout += String(chunk)))
  child.stderr.on('data', (chunk) => (output.stderr += String(chunk)))
  const finished = new Promise<{ exitCode: number | null; stdout: string; stderr: string }>((resolve) => {
    child.on('close', (exitCode) => resolve({ exitCode, ...output }))
  })
  return { child, output, finished }
}

test.describe('seiton CLI', () => {
  let configDir: string
  let tokenName: string

  test.beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), 'seiton-cli-e2e-'))
    tokenName = uniqueName('cli')
  })

  // 途中で失敗しても有効なトークンを残さない（残ると上限に達し、以後の発行が失敗する）
  test.afterEach(async ({ request }) => {
    await rm(configDir, { recursive: true, force: true })
    const res = await request.get('/api/settings/api-tokens')
    const { tokens } = (await res.json()) as { tokens: { id: string; name: string }[] }
    for (const token of tokens.filter((t) => t.name === tokenName)) {
      await request.delete(`/api/settings/api-tokens/${token.id}`)
    }
  })

  test('ブラウザで承認してログインし、参照系のコマンドを実行できる', async ({ page, request }) => {
    const service = await createServiceFixture(request)

    const login = startCli(configDir, 'auth', 'login', '--no-browser', '--storage', 'file')
    try {
      await expect.poll(() => login.output.stderr).toContain('/cli/authorize?')
      await page.goto(/https?:\/\/\S+\/cli\/authorize\?\S+/.exec(login.output.stderr)![0])
      await page.getByLabel('名前').fill(tokenName)
      await page.getByRole('button', { name: '承認' }).click()
      await expect(page.getByText('承認を受け付けました')).toBeVisible()

      const result = await login.finished
      expect(result.exitCode, result.stderr).toBe(0)
      expect(JSON.parse(result.stdout)).toMatchObject({
        user: { email: E2E_ADMIN_USER.email },
        organization: { name: E2E_ORG.name },
        token: { name: tokenName, scope: 'read' },
      })
    } finally {
      login.child.kill()
    }

    const run = (...argv: string[]) => startCli(configDir, ...argv).finished
    const services = await run('service', 'list')
    expect(services.exitCode, services.stderr).toBe(0)
    expect(JSON.parse(services.stdout).services).toContainEqual(expect.objectContaining({ id: service.serviceId }))

    // 表の列は一覧のキーに依存するため、すべての一覧で表を作れることを確かめる
    const lists = ['credential', 'location', 'note', 'task', 'service', 'team', 'user', 'integration']
    const results = await Promise.all(lists.map((resource) => run(resource, 'list', '--format', 'table')))
    for (const [i, result] of results.entries()) {
      expect(result.exitCode, `${lists[i]}: ${result.stderr}`).toBe(0)
      expect(result.stdout, lists[i]).toMatch(/^(\(no results\)|[A-Z]+( [A-Z]+)*( {2,}|$))/)
    }

    const missing = await run('credential', 'get', 'does-not-exist')
    expect(missing.exitCode).toBe(5)
    expect(JSON.parse(missing.stderr).error.code).toBe('NOT_FOUND')
  })
})
