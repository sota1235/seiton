import type { ApiClient, ApiRequest } from '../api-client'
import type { CliContext, CliDeps } from '../context'
import type { CliError } from '../errors'
import type { ListView } from '../output'

/**
 * API を呼ぶコマンドの定義（docs/specs/spec-cli.md §6.2）。
 * commander のコマンド・`seiton schema` の出力はどちらもここから作る
 */
export type CommandDefinition = {
  /** 例: ['credential', 'list'] / ['credential', 'admins', 'add'] */
  name: readonly [string, ...string[]]
  description: string
  /** 位置引数。パスの :name に入る ID か、execute が受け取る値 */
  args?: readonly string[]
  /** 既定は GET */
  method?: ApiRequest['method']
  path: string
  /** 同じ階層に別の API があり、ID として送ると違う結果が返る値 */
  reservedIds?: readonly string[]
  options?: readonly OptionDefinition[]
  list?: ListView
  /** 詳細 API が無いリソースで、一覧から ID が一致する 1 件を取り出す */
  pickFromList?: { key: string; as: string }
  /** 破壊的操作。--yes が無ければ、この説明を出して拒否する */
  destructive?: string
  /** 更新系。変更する項目が 1 つも無ければ拒否する */
  requiresChange?: boolean
  /** オプションの値からそのまま作れないボディを組み立てる */
  buildBody?: (body: Record<string, unknown>, local: LocalValues) => Record<string, unknown>
  /** 1 リクエストで終わらないコマンドの処理 */
  run?: (input: RunInput) => Promise<RunResult>
  /** 引数がそのままリクエストにならないコマンドの処理。--dry-run と出力も自分で扱う */
  execute?: (ctx: CliContext, params: Record<string, string>, local: LocalValues) => Promise<void>
  /** MCP のツールとして公開しない。手元のファイルや Git リポジトリを読むコマンド */
  cliOnly?: boolean
}

/** API に送らず、コマンドの動作だけを変えるオプションの値 */
export type LocalValues = Record<string, unknown>

export type RunInput = {
  client: ApiClient
  deps: CliDeps
  request: ResolvedRequest
  local: LocalValues
}

export type RunResult = {
  body: unknown
  /** 結果を出力したうえで、失敗として終了するとき */
  error?: CliError
}

export type ResolvedRequest = {
  method: NonNullable<ApiRequest['method']>
  path: string
  query: Record<string, string>
  body?: Record<string, unknown>
}

type OptionTarget =
  /** API のクエリパラメータ名 */
  | { query: string }
  /** リクエストボディのフィールド名 */
  | { body: string }
  /** パスの :name に入る ID */
  | { param: string }
  /** API に送らない値のキー */
  | { local: string }

export type OptionDefinition = OptionTarget & {
  flags: string
  description: string
  choices?: readonly string[]
  required?: boolean
  type?: 'string' | 'integer' | 'boolean'
  /** 同じフラグを繰り返して複数の値を渡せる */
  repeatable?: boolean
  /** 文字列を API に送る値へ変換する。不正な値は CliError を投げる */
  parse?: (value: string, deps: CliDeps) => unknown
  /** MCP のツールの引数にしない */
  cliOnly?: boolean
  /**
   * ファイルのパス（`-` で標準入力）を受け取るオプションを、MCP では内容を直接受け取る引数に置き換える。
   * MCP サーバーはエージェントに許可された範囲の外のファイルも読めるため、パスは受け取らない
   */
  inline?: { name: string; description: string }
}
