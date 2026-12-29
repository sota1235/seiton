import { Command, CommanderError, Option } from 'commander'
import { CLI_VERSION } from './api-client'
import { registerAuthCommands } from './commands/auth'
import { registerApiCommands } from './commands/register'
import { registerGuideCommands } from './commands/guide'
import { registerMcpCommand } from './commands/mcp'
import type { CliDeps } from './context'
import { CliError, EXIT_CODES } from './errors'
import { OUTPUT_FORMATS, toSafeJson } from './output'

export function createProgram(deps: CliDeps): Command {
  const program = new Command('seiton')
    .description('seiton: the inventory of non-human identities (API keys, service accounts)')
    .version(CLI_VERSION)
    .addOption(
      new Option(
        '--format <format>',
        'output format (default: table on a terminal, json otherwise). table shows only the main fields',
      ).choices(OUTPUT_FORMATS),
    )
    .option('--base-url <url>', 'URL of seiton (env: SEITON_BASE_URL)')
    .option(
      '--profile <name>',
      'settings to use when you work with several seiton servers (default: "default", env: SEITON_PROFILE)',
    )
    .option('-y, --yes', 'confirm a destructive command')
    .option('--dry-run', 'print the request as JSON without sending it')
    .option('-q, --quiet', 'print nothing to stdout on success')
    .option('-v, --verbose', 'print a summary of each request to stderr')
    .configureHelp({ showGlobalOptions: true })
    // エラーは run() が JSON で出すため、commander 自身には出させない。
    // サブコマンドを省いたときのヘルプは、stderr の JSON と混ざらないよう端末にだけ出す
    .configureOutput({
      writeOut: (text) => deps.stdout(text.trimEnd()),
      writeErr: (text) => {
        if (deps.isTTY) deps.stderr(text.trimEnd())
      },
      outputError: () => {},
    })
    .exitOverride()

  registerAuthCommands(program, deps)
  registerApiCommands(program, deps)
  registerGuideCommands(program, deps)
  registerMcpCommand(program, deps)
  return program
}

/** コマンドを実行し、exit code を返す */
export async function run(argv: string[], deps: CliDeps): Promise<number> {
  const error = await tryRun(argv, deps)
  if (!error) return 0
  deps.stderr(toSafeJson(error.toJSON(), 2))
  return error.exitCode
}

/** コマンドを実行し、失敗したらエラーを返す */
export async function tryRun(argv: string[], deps: CliDeps): Promise<CliError | null> {
  try {
    await createProgram(deps).parseAsync(argv, { from: 'user' })
    return null
  } catch (err) {
    return err instanceof CommanderError && err.exitCode === 0 ? null : toCliError(err)
  }
}

/** キーの値を誤った位置に渡しても出力に残らないよう、commander のメッセージから入力された値を除く */
function usageMessage(err: CommanderError): string {
  switch (err.code) {
    case 'commander.help':
      return 'Specify a command. See --help.'
    case 'commander.excessArguments':
      return 'Too many arguments. See --help.'
    default:
      return err.message
        .replace(/^error: /, '')
        .replace(/ argument '[\s\S]*' is invalid\./, ' argument is invalid.')
        .replace(/^(unknown option '[^'=]*)=[\s\S]*$/, "$1'")
  }
}

function toCliError(err: unknown): CliError {
  if (err instanceof CliError) return err
  if (err instanceof CommanderError) {
    return new CliError('USAGE', usageMessage(err), EXIT_CODES.USAGE)
  }
  return new CliError('UNEXPECTED', err instanceof Error ? err.message : String(err), EXIT_CODES.FAILURE)
}
