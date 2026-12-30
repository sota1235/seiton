// 拡張の zip を作り、web アプリの画面からダウンロードできる場所に置く（docs/adr/042-extension-zip-from-web.md）。
// 画面と更新の案内に出すバージョンは、zip と食い違わないよう、zip に入れた manifest から書き出す。
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 接続先は利用者がオプションページで設定するため、配布する zip にはどの接続先の権限も入れない。
// wxt.config.ts が読み込み時に参照するので、wxt を呼ぶ前に設定する
process.env['WXT_SEITON_ORIGINS'] = ''

const { zip } = await import('wxt')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.resolve(root, '../web/public/extension')

const [zipPath] = await zip({ root, browser: 'chrome', manifestVersion: 3 })
if (!zipPath) throw new Error('wxt が zip を出力しませんでした')

const manifest = JSON.parse(await readFile(path.join(root, '.output/chrome-mv3/manifest.json'), 'utf8'))

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })
await copyFile(zipPath, path.join(outDir, 'seiton-sync.zip'))
await writeFile(path.join(outDir, 'version.json'), `${JSON.stringify({ version: manifest.version })}\n`)

console.log(`seiton sync ${manifest.version} -> ${path.relative(process.cwd(), outDir)}`)
