import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// 公開物の tarball を作り、npm でインストールした状態で動くことを確かめる。
// ソースからの実行では、依存の宣言漏れや同梱漏れに気づけないため。
// 使い方: node check-package.mjs [tarball の出力先（空のディレクトリ）]
const FILES = ['LICENSE', 'README.md', 'dist', 'package.json']

const run = (command, args, options) => execFileSync(command, args, { encoding: 'utf8', ...options })
const fail = (message) => {
  throw new Error(message)
}

const { name, version } = JSON.parse(await readFile('package.json', 'utf8'))
const work = await mkdtemp(join(tmpdir(), 'seiton-cli-'))
try {
  const outDir = resolve(process.argv[2] ?? join(work, 'package'))
  await mkdir(outDir, { recursive: true })
  if ((await readdir(outDir)).length > 0) fail(`${outDir} is not empty`)
  run('pnpm', ['pack', '--pack-destination', outDir])
  const [tarball] = await readdir(outDir)

  const app = join(work, 'app')
  await mkdir(app)
  await writeFile(join(app, 'package.json'), '{"private":true}')
  run('npm', ['install', '--no-audit', '--no-fund', join(outDir, tarball)], { cwd: app })

  const installed = join(app, 'node_modules', name)
  const files = (await readdir(installed)).filter((file) => file !== 'node_modules').sort()
  if (files.join() !== [...FILES].sort().join()) fail(`Unexpected files in the package: ${files.join(', ')}`)
  const dist = await readdir(join(installed, 'dist'))
  if (dist.join() !== 'index.js') fail(`Unexpected files in dist: ${dist.join(', ')}`)

  const seiton = (...args) => run(join(app, 'node_modules', '.bin', 'seiton'), args, { cwd: app }).trim()
  if (seiton('--version') !== version) fail('seiton --version does not match package.json')
  if (!seiton('agent-guide').includes('seiton')) fail('seiton agent-guide printed nothing useful')
  console.log(`${name}@${version}: ${tarball} works after npm install`)
} finally {
  await rm(work, { recursive: true, force: true })
}
