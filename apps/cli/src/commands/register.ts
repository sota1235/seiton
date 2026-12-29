import { Option, type Command } from 'commander'
import { CliContext, type CliDeps } from '../context'
import { CliError, EXIT_CODES, usageError } from '../errors'
import { get, toSafeJson } from '../output'
import { assertNoSecret } from '../secrets'
import type { CommandDefinition, LocalValues, OptionDefinition, ResolvedRequest } from './definition'
import { LEAK_COMMANDS } from './leak-commands'
import { READ_COMMANDS } from './read-commands'
import { WRITE_COMMANDS } from './write-commands'

export const API_COMMANDS: readonly CommandDefinition[] = [...READ_COMMANDS, ...WRITE_COMMANDS, ...LEAK_COMMANDS]

const GROUP_DESCRIPTIONS: Record<string, string> = {
  credential: 'Credentials (API keys, service account keys, ...)',
  'credential admins': 'Admins of a credential',
  location: 'Locations where credentials are deployed',
  link: 'Links between credentials and locations',
  note: 'Notes',
  'note credentials': 'Credentials attached to a note',
  task: 'Inventory tasks that need attention',
  service: 'Services and their key / location types',
  team: 'Teams',
  user: 'Users',
  integration: 'Integrations and their scan history',
  leak: 'Leaked keys found by secret scanners',
}

export function registerApiCommands(program: Command, deps: CliDeps): void {
  for (const definition of API_COMMANDS) registerApiCommand(program, definition, deps)
}

/** ['credential', 'admins', 'add'] の途中のグループを、無ければ作りながらたどる */
function findOrCreateGroup(program: Command, names: readonly string[]): Command {
  return names.reduce((parent, name, i) => {
    const existing = parent.commands.find((command) => command.name() === name)
    return existing ?? parent.command(name).description(GROUP_DESCRIPTIONS[names.slice(0, i + 1).join(' ')] ?? '')
  }, program)
}

function registerApiCommand(program: Command, definition: CommandDefinition, deps: CliDeps): void {
  const command = findOrCreateGroup(program, definition.name.slice(0, -1))
    .command(definition.name.at(-1)!)
    .description(definition.description)

  const argNames = definition.args ?? []
  for (const name of argNames) command.argument(`<${name}>`)

  const options = (definition.options ?? []).map((optionDefinition) => {
    const option = new Option(optionDefinition.flags, optionDefinition.description)
    if (optionDefinition.choices) option.choices(optionDefinition.choices)
    if (optionDefinition.required) option.makeOptionMandatory()
    if (optionDefinition.repeatable) {
      option.argParser<string[]>((value, previous) => [...(previous ?? []), value])
    } else if (option.required) {
      // 既定では最後の値だけが使われ、残りが黙って捨てられる
      const { parseArg } = option
      option.argParser<unknown>((value, previous) => {
        if (previous !== undefined) throw usageError(`${option.long} can be specified only once.`)
        return parseArg ? parseArg(value, previous) : value
      })
    }
    command.addOption(option)
    return { definition: optionDefinition, key: option.attributeName(), flag: option.long ?? option.flags }
  })

  command.action(async () => {
    const values = command.opts<Record<string, string | string[] | true>>()
    const params: Record<string, string> = Object.fromEntries(argNames.map((name, i) => [name, command.args[i] ?? '']))
    const query: Record<string, string> = {}
    const fields: Record<string, unknown> = {}
    const local: LocalValues = {}
    for (const [name, value] of Object.entries(params)) assertNoSecret(name, value)
    for (const { definition: option, key, flag } of options) {
      const raw = values[key]
      if (raw === undefined) continue
      const value = await convert(option, raw, flag, deps)
      // 入力された文字列と、ファイルの内容など変換したあとの文字列の両方を調べる
      for (const text of [raw, value].flat()) {
        if (typeof text === 'string') assertNoSecret(option.inline?.name ?? flag.replace(/^--/, ''), text)
      }
      if ('query' in option) query[option.query] = String(value)
      else if ('body' in option) fields[option.body] = value
      else if ('param' in option) params[option.param] = String(value)
      else local[option.local] = value
    }

    if (definition.execute) {
      await definition.execute(await CliContext.create(deps, command), params, local)
      return
    }
    if (definition.requiresChange && Object.keys(fields).length === 0) {
      throw usageError(`Nothing to update. Specify at least one of: ${options.map(({ flag }) => flag).join(', ')}`)
    }
    const body = definition.buildBody ? definition.buildBody(fields, local) : fields
    const request: ResolvedRequest = {
      method: definition.method ?? 'GET',
      path: resolvePath(definition, params),
      query,
      ...(Object.keys(body).length > 0 ? { body } : {}),
    }
    await execute(await CliContext.create(deps, command), definition, request, params, local)
  })
}

async function convert(
  option: OptionDefinition,
  raw: string | string[] | true,
  flag: string,
  deps: CliDeps,
): Promise<unknown> {
  if (typeof raw !== 'string') return raw
  if (option.type === 'integer') {
    if (!/^\d+$/.test(raw)) throw usageError(`${flag} must be a non-negative integer.`)
    return Number(raw)
  }
  return option.parse ? option.parse(raw, deps) : raw
}

function resolvePath(definition: CommandDefinition, params: Record<string, string>): string {
  return definition.path.replace(/:(\w+)/g, (_match, name: string) => {
    const value = params[name] ?? ''
    // '.' や '..' は URL の正規化で別のパスになるため、ID として送らない
    if (!/^[A-Za-z0-9_-]+$/.test(value) || definition.reservedIds?.includes(value)) {
      throw usageError(`Invalid ${name === 'id' ? 'id' : `${name} id`}. Use the matching \`list\` command to find it.`)
    }
    return value
  })
}

async function execute(
  ctx: CliContext,
  definition: CommandDefinition,
  request: ResolvedRequest,
  params: Record<string, string>,
  local: LocalValues,
): Promise<void> {
  if (ctx.dryRun) {
    ctx.deps.stdout(toSafeJson(request, 2))
    return
  }
  if (definition.destructive && !ctx.confirmed) {
    throw usageError(`${definition.destructive} Run it again with --yes to confirm.`)
  }

  const client = await ctx.authenticatedClient()
  if (definition.run) {
    const { body, error } = await definition.run({ client, deps: ctx.deps, request, local })
    ctx.print(body)
    if (error) throw error
    return
  }

  const body = await client.request(request.path, request)
  if (definition.pickFromList) {
    const { key, as } = definition.pickFromList
    ctx.print({ [as]: pickById(body, key, as, params['id']) })
    return
  }
  ctx.print(body, definition.list)
}

function pickById(body: unknown, key: string, as: string, id: string | undefined): unknown {
  const rows = get(body, key)
  const row = Array.isArray(rows) ? rows.find((item) => get(item, 'id') === id) : undefined
  if (!row) {
    throw new CliError(
      'NOT_FOUND',
      `No ${as} with id ${id}. Use \`seiton ${as} list\` to find the id.`,
      EXIT_CODES.NOT_FOUND,
    )
  }
  return row
}
