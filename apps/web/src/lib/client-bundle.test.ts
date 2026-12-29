import fs from 'node:fs'
import path from 'node:path'
import { builtinModules } from 'node:module'
import ts from 'typescript'
import { describe, it, expect } from 'vitest'

/**
 * クライアントコンポーネントから辿れるモジュールが、Node.js の組み込みモジュールを
 * import していないことを確かめる。
 *
 * クライアントから 1 か所でも辿れると、バンドラがブラウザ用のポリフィルを同梱する。
 * 実際に、入力欄の上限の定数 1 つをサーバー向けのスキーマ定義から import したために、
 * node:crypto のポリフィル（約 430 KB）がインテグレーション詳細ページへ配信されていた。
 * ポリフィルは読み込み時に eval を試すため、Content-Security-Policy の違反にもなる
 * （src/lib/security-headers.ts）。
 *
 * 落ちたときは、クライアントが必要とする定数・型を依存のないモジュールへ分ける
 * （例: src/lib/integration-limits.ts）。型だけが必要なら `import type` にする。
 */

const SRC_DIR = path.resolve(__dirname, '..')
const REPO_ROOT = path.resolve(SRC_DIR, '../../..')
const EXTENSIONS = ['.ts', '.tsx']
const NODE_BUILTINS = new Set(builtinModules)

function isNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith('node:')) return true
  return NODE_BUILTINS.has(specifier.split('/')[0]!)
}

function isSourceFile(file: string): boolean {
  return EXTENSIONS.includes(path.extname(file)) && !/\.(test|stories)\.tsx?$/.test(file) && !file.endsWith('.d.ts')
}

function listSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return listSourceFiles(full)
    return isSourceFile(full) ? [full] : []
  })
}

function resolveFile(base: string): string | null {
  const candidates = [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => path.join(base, `index${ext}`))]
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null
}

/** ワークスペースのパッケージ（@seiton/*）の import を、package.json の exports からソースファイルへ解決する */
const workspacePackages = new Map<string, { dir: string; exports: Record<string, string> }>()
for (const group of ['packages', 'apps', 'jobs']) {
  const groupDir = path.join(REPO_ROOT, group)
  if (!fs.existsSync(groupDir)) continue
  for (const name of fs.readdirSync(groupDir)) {
    const manifestPath = path.join(groupDir, name, 'package.json')
    if (!fs.existsSync(manifestPath)) continue
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name?: string
      main?: string
      exports?: Record<string, string | Record<string, string>>
    }
    if (!manifest.name?.startsWith('@seiton/')) continue
    const exportsMap: Record<string, string> = {}
    for (const [key, value] of Object.entries(manifest.exports ?? {})) {
      const target = typeof value === 'string' ? value : (value['import'] ?? value['default'])
      if (typeof target === 'string') exportsMap[key] = target
    }
    if (!exportsMap['.'] && manifest.main) exportsMap['.'] = manifest.main
    workspacePackages.set(manifest.name, { dir: path.join(groupDir, name), exports: exportsMap })
  }
}

type Resolved =
  | { kind: 'file'; file: string }
  | { kind: 'builtin' }
  | { kind: 'external' }
  | { kind: 'unresolved' }

function resolveImport(specifier: string, importer: string): Resolved {
  if (isNodeBuiltin(specifier)) return { kind: 'builtin' }

  if (specifier.startsWith('.') || specifier.startsWith('@/')) {
    const base = specifier.startsWith('@/')
      ? path.join(SRC_DIR, specifier.slice(2))
      : path.resolve(path.dirname(importer), specifier)
    // スタイルシートなど、ソース以外の import は辿らない
    if (path.extname(base) && !EXTENSIONS.includes(path.extname(base))) return { kind: 'external' }
    const file = resolveFile(base)
    return file ? { kind: 'file', file } : { kind: 'unresolved' }
  }

  const [scope, name, ...rest] = specifier.split('/')
  const pkg = workspacePackages.get(`${scope}/${name}`)
  if (!pkg) return { kind: 'external' }
  const target = pkg.exports[rest.length === 0 ? '.' : `./${rest.join('/')}`]
  if (!target) return { kind: 'unresolved' }
  const file = resolveFile(path.join(pkg.dir, target))
  return file ? { kind: 'file', file } : { kind: 'unresolved' }
}

/** 実行時に残る import / re-export / 動的 import の参照先を返す（型だけの import は除く） */
function valueImports(file: string): string[] {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const specifiers: string[] = []

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      const named = clause?.namedBindings
      const onlyTypes =
        clause?.isTypeOnly ||
        (!!clause &&
          !clause.name &&
          !!named &&
          ts.isNamedImports(named) &&
          named.elements.length > 0 &&
          named.elements.every((element) => element.isTypeOnly))
      if (!onlyTypes) specifiers.push(node.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.isTypeOnly) specifiers.push(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return specifiers
}

function isClientEntry(file: string): boolean {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false)
  const first = source.statements[0]
  return (
    !!first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use client'
  )
}

const relative = (file: string) => path.relative(REPO_ROOT, file)

type Finding = { chain: string[]; builtin: string }

/** entry から辿れる範囲で、Node.js の組み込みモジュールへの import を探す */
function findBuiltinImports(entry: string): { findings: Finding[]; unresolved: string[] } {
  const findings: Finding[] = []
  const unresolved: string[] = []
  const visited = new Set<string>()

  const walk = (file: string, chain: string[]) => {
    if (visited.has(file)) return
    visited.add(file)
    for (const specifier of valueImports(file)) {
      const resolved = resolveImport(specifier, file)
      if (resolved.kind === 'builtin') {
        findings.push({ chain: [...chain, relative(file)], builtin: specifier })
      } else if (resolved.kind === 'file') {
        walk(resolved.file, [...chain, relative(file)])
      } else if (resolved.kind === 'unresolved') {
        unresolved.push(`${relative(file)} → ${specifier}`)
      }
    }
  }
  walk(entry, [])
  return { findings, unresolved }
}

describe('クライアントに配信されるモジュール', () => {
  const clientEntries = listSourceFiles(SRC_DIR).filter(isClientEntry)

  it('クライアントコンポーネントを検出できている', () => {
    // 検出の仕組みが壊れて「0 件を検査して成功」にならないようにする
    expect(clientEntries.length).toBeGreaterThan(20)
    expect(clientEntries.map(relative)).toContain(
      'apps/web/src/app/(dashboard)/integrations/components/rename-integration-dialog.tsx',
    )
  })

  it('Node.js の組み込みモジュールを import するモジュールへ辿れない', () => {
    const problems: string[] = []
    const unresolved = new Set<string>()
    for (const entry of clientEntries) {
      const result = findBuiltinImports(entry)
      for (const finding of result.findings) {
        problems.push(`${finding.chain.join('\n    → ')}\n    → ${finding.builtin}`)
      }
      for (const item of result.unresolved) unresolved.add(item)
    }

    // 解決できない import があると、その先を検査できていない
    expect([...unresolved], '解決できない import').toEqual([])
    expect(problems, 'クライアントから Node.js の組み込みモジュールへ辿れる').toEqual([])
  })

  it('サーバー向けのスキーマ定義（node:crypto に依存する）は、この検査で検出される', () => {
    // 検査そのものが効いていることの確認。integration-schemas.ts はサーバー専用で、
    // クライアントから import すると上のテストが落ちる
    const { findings } = findBuiltinImports(path.join(SRC_DIR, 'lib/integration-schemas.ts'))

    expect(findings.map((finding) => finding.builtin)).toContain('node:crypto')
  })
})
