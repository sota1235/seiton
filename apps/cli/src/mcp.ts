import type { Server } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { CLI_VERSION, type RetryLimit } from './api-client'
import type { CommandDefinition, OptionDefinition } from './commands/definition'
import { inputSchema, MCP_INSTRUCTIONS, optionName } from './commands/guide'
import { API_COMMANDS } from './commands/register'
import type { CliContext, CliDeps } from './context'
import { CliError, EXIT_CODES, usageError } from './errors'
import { isStaleToken } from './login-token'
import { toSafeJson } from './output'
import { tryRun } from './program'

/**
 * CLI のコマンドを MCP のツールとして公開する（docs/specs/spec-cli.md §8.3）。
 * 入力の検証や、キーの値を渡されたときの拒否が CLI とずれないよう、ツールの引数を
 * コマンドラインの引数に直して、CLI と同じ経路で実行する
 */

/** 接続先とトークンの組。一緒に扱い、トークンを発行元と違うサーバーに送らない */
type Session = { baseUrl: string; token: string }

/**
 * 起動と 1 回のツール実行で、回数の上限の解除を待つ時間。
 * クライアントが時間切れ（60 秒が多い）でやり直したあとに実行されると二重に登録されるため、それより十分に短くする
 */
const RETRY_WINDOW_MS = 20_000

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }

const meSchema = z.object({ token: z.object({ scope: z.string() }) })

/**
 * トークンの読み込みと確認は 1 度だけ行い、サーバーを作る関数を返す。
 * SDK は、クライアントが途中で従来の方式に切り替えるとサーバーを作り直すため、使い回せない
 */
export async function createMcpServerFactory(
  ctx: CliContext,
  resolveContext: () => Promise<CliContext>,
): Promise<() => Server> {
  let session = await resolveSession(ctx)
  const canWrite = await hasWriteScope(ctx, session.token)
  const definitions = new Map(
    API_COMMANDS.filter((definition) => !definition.cliOnly && (canWrite || isReadOnly(definition))).map((definition) => [
      toolName(definition),
      definition,
    ]),
  )

  const callTool = async (name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> => {
    const definition = definitions.get(name)
    if (!definition) return errorResult(usageError('Unknown tool.'))

    const used = session
    const retryLimit: RetryLimit = { until: Date.now() + RETRY_WINDOW_MS, signal }
    let result = await runTool(ctx, used, definition, args, retryLimit)
    if (result.error?.exitCode === EXIT_CODES.AUTH || result.error?.code === 'PROXY_AUTH') {
      // アクセストークンが切れていれば更新し、起動したあとに再ログインしていれば新しい接続先とトークンを使う。
      // 認証か前段のプロキシで拒否されたので、まだ何も実行されていない
      const isStale = isStaleToken(result.error)
      const latest = await resolveContext()
        .then((latestCtx) => resolveSession(latestCtx, isStale ? used.token : null))
        .catch((err: unknown) => (err instanceof CliError ? err : null))
      if (latest instanceof CliError) {
        if (isStale) return errorResult(latest)
      } else if (latest && (latest.token !== used.token || latest.baseUrl !== used.baseUrl)) {
        session = latest
        result = await runTool(ctx, latest, definition, args, retryLimit)
      }
    }
    return result.error ? errorResult(result.error, result.output) : { content: [{ type: 'text', text: result.output }] }
  }

  // ほかのコマンドの起動を遅くしないよう、使うときに読み込む
  const { Server } = await import('@modelcontextprotocol/server')
  return () => {
    const server = new Server(
      { name: 'seiton', version: CLI_VERSION },
      { capabilities: { tools: {} }, instructions: MCP_INSTRUCTIONS },
    )
    server.setRequestHandler('tools/list', () => ({ tools: [...definitions.values()].map(toolSchema) }))
    server.setRequestHandler('tools/call', ({ params }, { mcpReq }) =>
      callTool(params.name, params.arguments ?? {}, mcpReq.signal),
    )
    return server
  }
}

/** キーチェーンの確認を毎回出さないよう、起動時に 1 度だけ読んで使い回す */
async function resolveSession(ctx: CliContext, rejected: string | null = null): Promise<Session> {
  return { baseUrl: ctx.baseUrl, token: (await ctx.token(rejected)).value }
}

async function hasWriteScope(ctx: CliContext, token: string): Promise<boolean> {
  const me = meSchema.safeParse(await ctx.client(token).request('/api/me', { retryUntil: Date.now() + RETRY_WINDOW_MS }))
  return me.success && me.data.token.scope === 'write'
}

const isReadOnly = (definition: CommandDefinition) => (definition.method ?? 'GET') === 'GET'

const toolName = (definition: CommandDefinition) => ['seiton', ...definition.name].join('_').replaceAll('-', '_')

/** ツールの引数。ファイルを受け取るオプションは、内容を直接受け取る引数に置き換える */
function toolOptions(definition: CommandDefinition): { name: string; option: OptionDefinition }[] {
  return (definition.options ?? [])
    .filter((option) => !option.cliOnly)
    .map((option) => ({
      name: option.inline?.name ?? optionName(option),
      option: option.inline ? { ...option, description: option.inline.description } : option,
    }))
}

function toolSchema(definition: CommandDefinition) {
  const readOnly = isReadOnly(definition)
  return {
    name: toolName(definition),
    description: definition.destructive
      ? `${definition.description}. Confirm with the user before calling this`
      : definition.description,
    inputSchema: inputSchema(definition, toolOptions(definition)),
    annotations: readOnly
      ? { readOnlyHint: true, openWorldHint: false }
      : { readOnlyHint: false, destructiveHint: definition.destructive !== undefined, openWorldHint: false },
  }
}

async function runTool(
  ctx: CliContext,
  session: Session,
  definition: CommandDefinition,
  args: Record<string, unknown>,
  retryLimit: RetryLimit,
): Promise<{ output: string; error: CliError | null }> {
  const out: string[] = []
  let stdin: string | undefined
  const deps: CliDeps = {
    ...ctx.deps,
    retryLimit,
    env: {
      ...ctx.deps.env,
      SEITON_BASE_URL: session.baseUrl,
      SEITON_TOKEN: session.token,
      SEITON_PROFILE: ctx.profileName,
    },
    isTTY: false,
    // 標準入出力は MCP の通信に使うため、コマンドには触らせない
    stdout: (text) => out.push(text),
    readStdin: async () => {
      if (stdin === undefined) throw usageError('This tool cannot read from stdin.')
      return stdin
    },
  }

  try {
    const command = toArgv(definition, args)
    stdin = command.stdin
    const error = await tryRun([...(ctx.verbose ? ['--verbose'] : []), '--format=json', ...command.argv], deps)
    return { output: compactJson(out.join('\n')), error }
  } catch (err) {
    if (err instanceof CliError) return { output: '', error: err }
    throw err
  }
}

/** 値がフラグとして解釈されないよう、フラグとは `=` で、位置引数とは `--` で区切る。エラーに値を含めない */
function toArgv(definition: CommandDefinition, args: Record<string, unknown>): { argv: string[]; stdin?: string } {
  const options = new Map(toolOptions(definition).map(({ name, option }) => [name, option]))
  const positionals = definition.args ?? []
  const flags: string[] = []
  let stdin: string | undefined

  for (const [name, value] of Object.entries(args)) {
    if (positionals.includes(name)) continue
    const option = options.get(name)
    if (!option) throw usageError(`Unknown argument. Available: ${[...positionals, ...options.keys()].join(', ') || 'none'}`)
    const flag = `--${optionName(option)}`
    if (option.inline) {
      stdin = assertType(name, value, 'string')
      flags.push(`${flag}=-`)
    } else if (option.type === 'boolean') {
      if (assertType(name, value, 'boolean')) flags.push(flag)
    } else if (option.repeatable) {
      if (!Array.isArray(value)) throw usageError(`${name} must be an array.`)
      flags.push(...value.map((item) => `${flag}=${assertType(`Each ${name}`, item, 'string')}`))
    } else {
      flags.push(`${flag}=${assertType(name, value, option.type === 'integer' ? 'number' : 'string')}`)
    }
  }

  const values = positionals.map((name) => {
    if (args[name] === undefined) throw usageError(`${name} is required.`)
    return assertType(name, args[name], 'string')
  })
  // 実行してよいかは、destructiveHint を受け取った MCP クライアントが利用者に確かめる
  const confirmed = definition.destructive ? ['--yes'] : []
  return {
    argv: [...definition.name, ...confirmed, ...flags, '--', ...values],
    ...(stdin === undefined ? {} : { stdin }),
  }
}

type Primitives = { string: string; number: number; boolean: boolean }

function assertType<T extends keyof Primitives>(name: string, value: unknown, type: T): Primitives[T] {
  if (typeof value !== type) throw usageError(`${name} must be a ${type}.`)
  return value as Primitives[T]
}

/** エージェントが読む量を減らすため、字下げを除く */
function compactJson(text: string): string {
  return text ? toSafeJson(JSON.parse(text)) : ''
}

function errorResult(error: CliError, output = ''): ToolResult {
  return {
    content: [output, toSafeJson(error.toJSON())].filter(Boolean).map((text) => ({ type: 'text', text })),
    isError: true,
  }
}
