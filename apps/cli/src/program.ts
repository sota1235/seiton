import { Command, CommanderError, Option } from 'commander'
import { CLI_VERSION } from './api-client'
import { registerAuthCommands } from './commands/auth'
import { READ_COMMANDS, type ReadCommand } from './commands/read-commands'
import { CliContext, type CliDeps } from './context'
import { CliError, EXIT_CODES } from './errors'
import { get, OUTPUT_FORMATS, toSafeJson } from './output'

const GROUP_DESCRIPTIONS: Record<string, string> = {
  credential: 'Credentials (API keys, service account keys, ...)',
  location: 'Locations where credentials are deployed',
  note: 'Notes',
  task: 'Inventory tasks that need attention',
  service: 'Services and their key / location types',
  team: 'Teams',
  user: 'Users',
  integration: 'Integrations and their scan history',
}

async function runReadCommand(
  ctx: CliContext,
  definition: ReadCommand,
  args: Record<string, string>,
  query: Record<string, string>,
): Promise<void> {
  const path = definition.path.replace(/:(\w+)/g, (_match, name: string) => encodeURIComponent(args[name] ?? ''))
  const client = await ctx.authenticatedClient()
  const body = await client.request(path, { query })

  if (!definition.pickFromList) {
    ctx.print(body, definition.list)
    return
  }
  const { key, as } = definition.pickFromList
  const rows = get(body, key)
  const row = Array.isArray(rows) ? rows.find((item) => get(item, 'id') === args['id']) : undefined
  if (!row) {
    throw new CliError(
      'NOT_FOUND',
      `No ${as} with id ${args['id']}. Use \`seiton ${as} list\` to find the id.`,
      EXIT_CODES.NOT_FOUND,
    )
  }
  ctx.print({ [as]: row })
}

function registerReadCommand(program: Command, definition: ReadCommand, deps: CliDeps): void {
  const [group, verb] = definition.name
  const parent = verb
    ? (program.commands.find((command) => command.name() === group) ??
      program.command(group).description(GROUP_DESCRIPTIONS[group] ?? ''))
    : program
  const command = parent.command(verb ?? group).description(definition.description)

  const argNames = definition.args ?? []
  for (const name of argNames) command.argument(`<${name}>`)

  const options = (definition.options ?? []).map(({ flags, description, query, choices }) => {
    const option = new Option(flags, description)
    if (choices) option.choices(choices)
    command.addOption(option)
    return { key: option.attributeName(), query }
  })

  command.action(async () => {
    const values = command.opts<Record<string, string | true>>()
    const query: Record<string, string> = {}
    for (const option of options) {
      const value = values[option.key]
      if (value !== undefined) query[option.query] = String(value)
    }
    const args = Object.fromEntries(argNames.map((name, i) => [name, command.args[i] ?? '']))
    // '.' や '..' は URL の正規化で別のパスになるため、ID として送らない
    const invalid = Object.values(args).find(
      (value) => !/^[A-Za-z0-9_-]+$/.test(value) || definition.reservedIds?.includes(value),
    )
    if (invalid !== undefined) throw new CliError('USAGE', `Invalid id: "${invalid}"`, EXIT_CODES.USAGE)

    await runReadCommand(await CliContext.create(deps, command), definition, args, query)
  })
}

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
  for (const definition of READ_COMMANDS) registerReadCommand(program, definition, deps)
  return program
}

/** コマンドを実行し、exit code を返す */
export async function run(argv: string[], deps: CliDeps): Promise<number> {
  try {
    await createProgram(deps).parseAsync(argv, { from: 'user' })
    return 0
  } catch (err) {
    if (err instanceof CommanderError && err.exitCode === 0) return 0
    const error = toCliError(err)
    deps.stderr(toSafeJson(error.toJSON(), 2))
    return error.exitCode
  }
}

function toCliError(err: unknown): CliError {
  if (err instanceof CliError) return err
  if (err instanceof CommanderError) {
    const message =
      err.code === 'commander.help' ? 'Specify a command. See --help.' : err.message.replace(/^error: /, '')
    return new CliError('USAGE', message, EXIT_CODES.USAGE)
  }
  return new CliError('UNEXPECTED', err instanceof Error ? err.message : String(err), EXIT_CODES.FAILURE)
}
