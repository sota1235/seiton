import { execFileSync, spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 公開物の tarball を npm でインストールした状態で動くことを確かめる。
// ソースからの実行では、依存の宣言漏れや同梱漏れに気づけないため。
// 使い方: node check-package.mjs [tarball]（省略すると、その場で作って確かめる）
const FILES = ['LICENSE', 'README.md', 'dist', 'package.json']

const run = (command, args, options) => execFileSync(command, args, { encoding: 'utf8', ...options })
const fail = (message) => {
  throw new Error(message)
}

/** MCP SDK は `seiton mcp` のときだけ読み込むため、ほかのコマンドでは依存の漏れに気づけない */
async function checkMcp(command, cwd) {
  const api = createServer((_req, res) => res.end(JSON.stringify({ token: { scope: 'read' } })))
  await new Promise((done) => api.listen(0, '127.0.0.1', done))
  const child = spawn(command, ['mcp'], {
    cwd,
    env: {
      PATH: process.env.PATH,
      SEITON_CONFIG_DIR: cwd,
      SEITON_BASE_URL: `http://127.0.0.1:${api.address().port}`,
      SEITON_TOKEN: `seiton_pat_${'a'.repeat(43)}`,
    },
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 30_000,
  })
  try {
    const params = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'check', version: '1' } }
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params })}\n`)
    let output = ''
    for await (const chunk of child.stdout) {
      output += chunk
      if (output.includes('\n')) break
    }
    if (!output.includes('"serverInfo"')) fail('seiton mcp did not start')
  } finally {
    child.kill()
    api.close()
  }
}

const packageDir = dirname(fileURLToPath(import.meta.url))
const { name, version } = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'))
const work = await mkdtemp(join(tmpdir(), 'seiton-cli-'))
try {
  let tarball = process.argv[2] && resolve(process.argv[2])
  if (!tarball) {
    const outDir = join(work, 'package')
    await mkdir(outDir)
    // pnpm の ignoreScripts が有効だと pack 時に prepack が動かず、dist が入らないため先にビルドする
    run(process.execPath, ['build.mjs'], { cwd: packageDir })
    run('pnpm', ['pack', '--pack-destination', outDir], { cwd: packageDir })
    tarball = join(outDir, (await readdir(outDir))[0])
  }

  const app = join(work, 'app')
  await mkdir(app)
  await writeFile(join(app, 'package.json'), '{"private":true}')
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', tarball], { cwd: app })

  const installed = join(app, 'node_modules', name)
  const files = (await readdir(installed)).filter((file) => file !== 'node_modules').sort()
  if (files.join() !== [...FILES].sort().join()) fail(`Unexpected files in the package: ${files.join(', ')}`)
  const dist = await readdir(join(installed, 'dist'))
  if (dist.join() !== 'index.js') fail(`Unexpected files in dist: ${dist.join(', ')}`)

  const seiton = (...args) => run(join(app, 'node_modules', '.bin', 'seiton'), args, { cwd: app }).trim()
  if (seiton('--version') !== version) fail('seiton --version does not match package.json')
  if (!seiton('agent-guide').includes('seiton')) fail('seiton agent-guide printed nothing useful')
  await checkMcp(join(app, 'node_modules', '.bin', 'seiton'), app)
  console.log(`${name}@${version}: ${basename(tarball)} works after npm install`)
} finally {
  await rm(work, { recursive: true, force: true })
}
