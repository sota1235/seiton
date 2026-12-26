import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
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
  console.log(`${name}@${version}: ${basename(tarball)} works after npm install`)
} finally {
  await rm(work, { recursive: true, force: true })
}
