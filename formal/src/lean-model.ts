import { execFileSync } from 'node:child_process'
import path from 'node:path'

const BINARY = path.resolve(import.meta.dirname, '../.lake/build/bin/decide')

/** Lean のモデル（formal/Main.lean）に入力をまとめて渡し、判定の結果を同じ順で受け取る */
export function runLeanModel(model: 'sign-in' | 'page-access', inputs: readonly unknown[]): unknown[] {
  const output = execFileSync(BINARY, [model], {
    input: inputs.map((input) => JSON.stringify(input)).join('\n'),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  const results = output.trimEnd().split('\n').map((line): unknown => JSON.parse(line))
  if (results.length !== inputs.length) {
    throw new Error(`入力 ${inputs.length} 件に対し、Lean の結果が ${results.length} 件でした`)
  }
  return results
}
