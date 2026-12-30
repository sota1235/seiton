import { readFile, stat } from 'node:fs/promises'
import { CliError, EXIT_CODES, usageError } from '../errors'
import { get } from '../output'
import type { CommandDefinition, OptionDefinition, RunInput, RunResult } from './definition'

const HINT_MAX_LENGTH = 20
/** 値そのものを渡したとみなすプレフィックス（docs/specs/spec-cli.md §9） */
const SECRET_PREFIXES = [
  'seiton_pat_',
  'seiton_at_',
  'seiton_rt_',
  'sk-',
  'ghp_',
  'gho_',
  'ghu_',
  'ghs_',
  'ghr_',
  'github_pat_',
  'glpat-',
  'xox',
  'AKIA',
  'ASIA',
  'AIza',
  'ops_',
]

/** キーの値を誤って渡しても受け付けない。エラーにも値を含めない */
function parseHint(raw: string): string {
  const value = raw.trim()
  if (value.length > HINT_MAX_LENGTH || SECRET_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    throw usageError(
      '--hint looks like the secret itself. Pass only its last 4 characters. If the value was exposed, rotate the key.',
    )
  }
  return value
}

function parseRotatedAt(value: string): string {
  if (value === 'now') return new Date().toISOString()
  const date = /^\d{4}-\d{2}-\d{2}(T.+)?$/.test(value) ? new Date(value) : null
  // Date は 2 月 30 日などを翌月に読み替えるため、日付だけを取り出して往復で変わらないことを確かめる
  const day = value.slice(0, 10)
  if (
    !date ||
    Number.isNaN(date.getTime()) ||
    new Date(`${day}T00:00:00Z`).getUTCDate() !== Number(day.slice(8))
  ) {
    throw usageError('--last-rotated-at must be "now" or an ISO 8601 date such as 2026-12-01 or 2026-12-01T09:00:00Z.')
  }
  return date.toISOString()
}

const noneToNull = (value: string) => (value === 'none' ? null : value)

const SENSITIVITY: OptionDefinition = {
  flags: '--sensitivity <level>',
  description: 'sensitivity level',
  body: 'sensitivityLevel',
  choices: ['critical', 'high', 'medium', 'low'],
}
const ROTATION_DAYS: OptionDefinition = {
  flags: '--rotation-days <n>',
  description: 'rotation period in days (max 1000)',
  body: 'rotationPeriodDays',
  type: 'integer',
}
const PURPOSE: OptionDefinition = {
  flags: '--purpose <text>',
  description: 'what the credential is used for',
  body: 'purpose',
}
const CREDENTIAL_NAME: OptionDefinition = {
  flags: '--name <text>',
  description: 'display name of the credential',
  body: 'name',
}
const PERMISSIONS: OptionDefinition = {
  flags: '--permissions <text>',
  description: 'what the credential is allowed to do, as free text',
  body: 'permissions',
  parse: (value) => ({ source: 'manual', freeText: value }),
}
const ADMINS: OptionDefinition = {
  flags: '--admin <userId>',
  description: 'admin user id (repeatable; default: you)',
  body: 'adminUserIds',
  repeatable: true,
}
const USER: OptionDefinition = { flags: '--user <id>', description: 'user id', body: 'userId', required: true }

const MANUAL_LOCATION: readonly OptionDefinition[] = [
  { flags: '--name <text>', description: 'display name of the location', body: 'name' },
  {
    flags: '--identifier <text>',
    description: 'where the credential is, for example owner/repo:SECRET_NAME',
    body: 'identifier',
    required: true,
  },
  { flags: '--service <id>', description: 'service id', body: 'serviceId', required: true },
  { flags: '--type <id>', description: 'location type id', body: 'typeId', required: true },
  { flags: '--note <text>', description: 'note about the location', body: 'note' },
  ADMINS,
]

const LINK: readonly OptionDefinition[] = [
  { flags: '--credential <id>', description: 'credential id', param: 'credential', required: true },
  { flags: '--location <id>', description: 'location id', body: 'locationId', required: true },
]

const NOTE_CATEGORY: OptionDefinition = {
  flags: '--category <category>',
  description: 'category',
  body: 'category',
  choices: ['system', 'project', 'team', 'audit', 'other'],
}
const NOTE_DESCRIPTION: OptionDefinition = {
  flags: '--description <text>',
  description: 'one-line summary',
  body: 'description',
}
/** API の上限（5000 文字）を UTF-8 で表せる最大のバイト数 */
const NOTE_BODY_MAX_BYTES = 5000 * 4

const NOTE_BODY: OptionDefinition = {
  flags: '--body-file <path>',
  description: 'Markdown file with the body ("-" for stdin)',
  body: 'body',
  inline: { name: 'body', description: 'body in Markdown (max 5000 characters)' },
  parse: async (value, deps) => {
    if (value === '-') return deps.readStdin()
    const info = await stat(value).catch((err: Error) => {
      throw usageError(`Cannot read --body-file: ${err.message}`)
    })
    if (!info.isFile()) throw usageError('--body-file must be a regular file ("-" reads stdin).')
    if (info.size > NOTE_BODY_MAX_BYTES) throw usageError('--body-file is too large. The body can be up to 5000 characters.')
    return readFile(value, 'utf8').catch((err: Error) => {
      throw usageError(`Cannot read --body-file: ${err.message}`)
    })
  },
}

/** 同じサービス・キータイプ・末尾の Credential が稼働中なら、作らずにそれを返す */
async function createCredential({ client, request, local }: RunInput): Promise<RunResult> {
  if (!local['ifNotExists']) return { body: await client.request(request.path, request) }

  const { serviceId, keyTypeId, identifierHint } = request.body ?? {}
  const existing = get(
    await client.request(request.path, {
      // 一覧は件数の上限で切られるため、末尾でも絞る。古いサーバーは identifierHint を無視して全件を返す
      query: { status: 'active', serviceId: String(serviceId), identifierHint: String(identifierHint) },
    }),
    'items',
  )
  const items: unknown[] = Array.isArray(existing) ? existing : []
  // 末尾を返さない古いサーバーでは照合できず、実行のたびに重複して作ってしまう
  if (items.length > 0 && items.every((item) => get(item, 'identifierHint') === undefined)) {
    throw new CliError('SERVER', 'This seiton server does not support --if-not-exists.', EXIT_CODES.FAILURE)
  }
  const match = items.find(
    (item) => get(item, 'identifierHint') === identifierHint && get(item, 'keyType.id') === keyTypeId,
  )
  if (match) return { body: { credential: match, created: false } }

  const created = (await client.request(request.path, request)) as Record<string, unknown>
  return { body: { ...created, created: true } }
}

const SCAN_POLL_SECONDS = 5
const SCAN_DEFAULT_TIMEOUT_SECONDS = 600

async function scanIntegration({ client, deps, request, local }: RunInput): Promise<RunResult> {
  const started = await client.request(request.path, request)
  if (!local['wait']) return { body: started }

  const scanLogId = get(started, 'scanLogId')
  if (typeof scanLogId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(scanLogId)) {
    throw new CliError('SERVER', 'The scan was started but the server did not return its id.', EXIT_CODES.FAILURE)
  }
  // 待っている間に中断・失敗しても、後から結果を確認できるようにする
  deps.stderr(`Scan started (scan log ${scanLogId}). Waiting for it to finish...`)

  const timeout = Number(local['timeout'] ?? SCAN_DEFAULT_TIMEOUT_SECONDS)
  const logPath = `${request.path}-logs/${scanLogId}`
  const deadline = Date.now() + timeout * 1000
  for (let left = timeout * 1000; left > 0; left = deadline - Date.now()) {
    await deps.sleep(Math.min(SCAN_POLL_SECONDS * 1000, left))
    const log = await client.request(logPath, { retryUntil: deadline }).catch((err: unknown) => {
      // スキャンは続いているので、時間が残っていれば次の確認まで待つ
      if (err instanceof CliError && err.code === 'RATE_LIMITED') return null
      throw err
    })
    if (log === null) continue
    const status = get(log, 'status')
    if (status === 'queued' || status === 'running') continue
    return status === 'failed' || status === 'interrupted'
      ? { body: log, error: new CliError('SCAN_FAILED', `The scan ended as "${status}".`, EXIT_CODES.FAILURE) }
      : { body: log }
  }
  throw new CliError(
    'TIMEOUT',
    `The scan did not finish within ${timeout} seconds. It is still running; check scan log ${scanLogId} later.`,
    EXIT_CODES.FAILURE,
  )
}

/** 登録・更新系コマンド。write スコープのトークンが必要 */
export const WRITE_COMMANDS: readonly CommandDefinition[] = [
  {
    name: ['credential', 'create'],
    description: 'Register a credential. Never pass the secret value, only its last 4 characters with --hint',
    method: 'POST',
    path: '/api/inventory/credentials',
    options: [
      { flags: '--service <id>', description: 'service id', body: 'serviceId', required: true },
      { flags: '--key-type <id>', description: 'key type id', body: 'keyTypeId', required: true },
      {
        flags: '--hint <text>',
        description: 'last 4 characters of the secret',
        body: 'identifierHint',
        parse: parseHint,
      },
      CREDENTIAL_NAME,
      PURPOSE,
      PERMISSIONS,
      { flags: '--owner-team <id>', description: 'owner team id', body: 'ownerTeamId' },
      SENSITIVITY,
      ROTATION_DAYS,
      ADMINS,
      {
        flags: '--if-not-exists',
        description: 'return the active credential with the same service, key type and hint if there is one',
        local: 'ifNotExists',
        type: 'boolean',
      },
    ],
    buildBody: (body, local) => {
      if (local['ifNotExists'] && !body['identifierHint']) throw usageError('--if-not-exists requires --hint.')
      return body
    },
    run: createCredential,
  },
  {
    name: ['credential', 'update'],
    description: 'Update a credential',
    args: ['id'],
    method: 'PATCH',
    path: '/api/inventory/credentials/:id',
    requiresChange: true,
    options: [
      CREDENTIAL_NAME,
      PURPOSE,
      PERMISSIONS,
      SENSITIVITY,
      ROTATION_DAYS,
      {
        flags: '--last-rotated-at <date>',
        description: 'when the credential was last rotated ("now" or an ISO 8601 date)',
        body: 'lastRotatedAt',
        parse: parseRotatedAt,
      },
      {
        flags: '--owner-team <id>',
        description: 'owner team id ("none" to clear)',
        body: 'ownerTeamId',
        parse: noneToNull,
      },
    ],
  },
  {
    name: ['credential', 'archive'],
    description: 'Archive a credential (does not revoke it at the issuer)',
    args: ['id'],
    method: 'DELETE',
    path: '/api/inventory/credentials/:id',
    destructive: 'This archives the credential.',
  },
  {
    name: ['credential', 'restore'],
    description: 'Restore an archived credential',
    args: ['id'],
    method: 'POST',
    path: '/api/inventory/credentials/:id/restore',
  },
  {
    name: ['credential', 'plan-revoke'],
    description: 'Mark a credential as planned to be revoked, or clear the mark',
    args: ['id'],
    method: 'POST',
    path: '/api/inventory/credentials/:id/planned-action',
    destructive: 'This changes the revocation plan of the credential.',
    options: [
      { flags: '--note <text>', description: 'reason', body: 'note' },
      { flags: '--clear', description: 'clear the plan', local: 'clear', type: 'boolean' },
    ],
    buildBody: (body, local) => {
      if (!local['clear']) return { plannedAction: 'revoke', ...body }
      if ('note' in body) throw usageError('--note cannot be used with --clear.')
      return { plannedAction: null }
    },
  },
  {
    name: ['credential', 'add-location'],
    description: 'Register a location that is not scanned, and link it to a credential',
    args: ['id'],
    method: 'POST',
    path: '/api/inventory/credentials/:id/manual-locations',
    options: MANUAL_LOCATION,
  },
  {
    name: ['credential', 'admins', 'add'],
    description: 'Add an admin to a credential',
    args: ['id'],
    method: 'POST',
    path: '/api/inventory/credentials/:id/admins',
    options: [USER],
  },
  {
    name: ['credential', 'admins', 'remove'],
    description: 'Remove an admin from a credential',
    args: ['id'],
    method: 'DELETE',
    path: '/api/inventory/credentials/:id/admins',
    destructive: 'This removes the admin from the credential.',
    options: [USER],
  },

  {
    name: ['location', 'create'],
    description: 'Register a location that is not scanned',
    method: 'POST',
    path: '/api/inventory/locations',
    options: MANUAL_LOCATION,
  },
  {
    name: ['location', 'update'],
    description: 'Update a location (only --name can be changed if the location was found by a scan)',
    args: ['id'],
    method: 'PATCH',
    path: '/api/inventory/locations/:id',
    requiresChange: true,
    // 登録と同じ項目のうち、管理者以外を任意で変更できる
    options: MANUAL_LOCATION.filter((option) => option !== ADMINS).map((option) => ({ ...option, required: false })),
  },
  {
    name: ['location', 'archive'],
    description: 'Archive a manually registered location',
    args: ['id'],
    method: 'DELETE',
    path: '/api/inventory/locations/:id',
    destructive: 'This archives the location.',
  },
  {
    name: ['location', 'restore'],
    description: 'Restore an archived location',
    args: ['id'],
    method: 'POST',
    path: '/api/inventory/locations/:id/restore',
  },

  {
    name: ['link', 'create'],
    description: 'Record that a credential is deployed to a location',
    method: 'POST',
    path: '/api/inventory/credentials/:credential/links',
    options: LINK,
  },
  {
    name: ['link', 'delete'],
    description: 'Remove the link between a credential and a location',
    method: 'DELETE',
    path: '/api/inventory/credentials/:credential/links',
    destructive: 'This removes the link between the credential and the location.',
    options: LINK,
  },

  {
    name: ['note', 'create'],
    description: 'Create a note',
    method: 'POST',
    path: '/api/notes',
    options: [
      { flags: '--title <text>', description: 'title', body: 'title', required: true },
      NOTE_DESCRIPTION,
      NOTE_BODY,
      NOTE_CATEGORY,
      { flags: '--owner-team <id>', description: 'owner team id', body: 'ownerTeamId' },
      {
        flags: '--credential <id>',
        description: 'credential id to attach (repeatable)',
        body: 'credentialIds',
        repeatable: true,
      },
    ],
  },
  {
    name: ['note', 'update'],
    description: 'Update a note',
    args: ['id'],
    method: 'PATCH',
    path: '/api/notes/:id',
    requiresChange: true,
    options: [
      { flags: '--title <text>', description: 'title', body: 'title' },
      NOTE_DESCRIPTION,
      NOTE_BODY,
      NOTE_CATEGORY,
      {
        flags: '--owner-team <id>',
        description: 'owner team id ("none" to clear)',
        body: 'ownerTeamId',
        parse: noneToNull,
      },
    ],
  },
  {
    name: ['note', 'archive'],
    description: 'Archive a note',
    args: ['id'],
    method: 'PATCH',
    path: '/api/notes/:id',
    destructive: 'This archives the note.',
    buildBody: () => ({ status: 'archived' }),
  },
  {
    name: ['note', 'restore'],
    description: 'Restore an archived note',
    args: ['id'],
    method: 'PATCH',
    path: '/api/notes/:id',
    buildBody: () => ({ status: 'active' }),
  },
  {
    name: ['note', 'credentials', 'add'],
    description: 'Attach credentials to a note',
    args: ['id'],
    method: 'POST',
    path: '/api/notes/:id/credentials',
    options: [
      {
        flags: '--credential <id>',
        description: 'credential id (repeatable)',
        body: 'credentialIds',
        repeatable: true,
        required: true,
      },
    ],
  },
  {
    name: ['note', 'credentials', 'remove'],
    description: 'Detach a credential from a note',
    args: ['id'],
    method: 'DELETE',
    path: '/api/notes/:id/credentials/:credential',
    destructive: 'This detaches the credential from the note.',
    options: [{ flags: '--credential <id>', description: 'credential id', param: 'credential', required: true }],
  },

  {
    name: ['integration', 'scan'],
    description: 'Start a scan of an integration. Check its result with scan-log',
    args: ['id'],
    method: 'POST',
    path: '/api/integrations/:id/scan',
    options: [
      {
        flags: '--wait',
        description: 'wait for the scan to finish and print its result (exit 1 if it failed)',
        local: 'wait',
        type: 'boolean',
        // 待っている間に、MCP クライアントが時間切れで呼び出しを打ち切る
        cliOnly: true,
      },
      {
        flags: '--timeout <sec>',
        description: `how long --wait waits, in seconds (default: ${SCAN_DEFAULT_TIMEOUT_SECONDS})`,
        local: 'timeout',
        type: 'integer',
        cliOnly: true,
      },
    ],
    buildBody: (body, local) => {
      if ('timeout' in local && !local['wait']) throw usageError('--timeout requires --wait.')
      if (local['timeout'] === 0) throw usageError('--timeout must be at least 1.')
      return body
    },
    run: scanIntegration,
  },
]
