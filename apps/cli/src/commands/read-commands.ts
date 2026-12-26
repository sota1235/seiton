import type { ListView } from '../output'

/** 参照系コマンドの定義。1 件が 1 つの GET リクエストに対応する（docs/spec-cli.md §6.2） */
export type ReadCommand = {
  /** 例: ['credential', 'list'] */
  name: readonly [string] | readonly [string, string]
  description: string
  /** 位置引数の ID。パスの :name に入る */
  args?: readonly string[]
  path: string
  /** 同じ階層に別の API があり、ID として送ると違う結果が返る値 */
  reservedIds?: readonly string[]
  options?: readonly ReadOption[]
  list?: ListView
  /** 詳細 API が無いリソースで、一覧から ID が一致する 1 件を取り出す */
  pickFromList?: { key: string; as: string }
}

type ReadOption = {
  flags: string
  description: string
  /** API のクエリパラメータ名 */
  query: string
  choices?: readonly string[]
}

const STATUS: ReadOption = {
  flags: '--status <status>',
  description: 'filter by status (default: active)',
  query: 'status',
  choices: ['active', 'archived', 'all'],
}
const SERVICE: ReadOption = { flags: '--service <id>', description: 'filter by service id', query: 'serviceId' }
const ORDER: ReadOption = {
  flags: '--order <order>',
  description: 'sort order',
  query: 'order',
  choices: ['asc', 'desc'],
}
const PAGE: ReadOption = { flags: '--page <n>', description: 'page number', query: 'page' }
const HISTORY_OPTIONS: readonly ReadOption[] = [
  PAGE,
  { flags: '--limit <n>', description: 'items per page (max 100)', query: 'limit' },
]
const HISTORY_VIEW: ListView = {
  key: 'logs',
  columns: [
    ['DATE', 'createdAt'],
    ['ACTION', 'action'],
    ['ACTOR', 'actorType'],
    ['TOKEN', 'apiTokenName'],
  ],
}

const LOCATION_RESERVED_IDS = ['credentials', 'locations']

export const READ_COMMANDS: readonly ReadCommand[] = [
  { name: ['whoami'], description: 'Show the current user, organization, role and token', path: '/api/me' },

  {
    name: ['credential', 'list'],
    description: 'List credentials',
    path: '/api/inventory/credentials',
    options: [
      STATUS,
      SERVICE,
      { flags: '--search <text>', description: 'filter by name (partial match)', query: 'search' },
      ORDER,
    ],
    list: {
      key: 'items',
      columns: [
        ['ID', 'id'],
        ['SERVICE', 'service.name'],
        ['TYPE', 'keyType.name'],
        ['NAME', 'name'],
        ['STATUS', 'status'],
        ['TEAM', 'ownerTeamName'],
        ['LOCATIONS', 'locationCount'],
      ],
    },
  },
  {
    name: ['credential', 'get'],
    description: 'Show a credential',
    args: ['id'],
    path: '/api/inventory/credentials/:id',
  },
  {
    name: ['credential', 'history'],
    description: 'Show the change history of a credential',
    args: ['id'],
    path: '/api/inventory/credentials/:id/history',
    options: HISTORY_OPTIONS,
    list: HISTORY_VIEW,
  },

  {
    name: ['location', 'list'],
    description: 'List locations where credentials are deployed',
    path: '/api/inventory/locations',
    options: [
      STATUS,
      SERVICE,
      {
        flags: '--link-status <status>',
        description: 'filter by whether a credential is linked',
        query: 'linkStatus',
        choices: ['linked', 'unlinked'],
      },
      { flags: '--search <text>', description: 'filter by identifier (partial match)', query: 'search' },
      {
        flags: '--sort <field>',
        description: 'sort field',
        query: 'sort',
        choices: ['identifier', 'lastSeenAt', 'firstDetectedAt'],
      },
      ORDER,
    ],
    list: {
      key: 'items',
      columns: [
        ['ID', 'id'],
        ['SERVICE', 'service.name'],
        ['TYPE', 'type.name'],
        ['IDENTIFIER', 'identifier'],
        ['LINKED', 'isLinked'],
        ['LAST SEEN', 'lastSeenAt'],
      ],
    },
  },
  { name: ['location', 'get'], description: 'Show a location', args: ['id'], path: '/api/inventory/:id', reservedIds: LOCATION_RESERVED_IDS },
  {
    name: ['location', 'history'],
    description: 'Show the change history of a location',
    args: ['id'],
    path: '/api/inventory/:id/history',
    reservedIds: LOCATION_RESERVED_IDS,
    options: HISTORY_OPTIONS,
    list: HISTORY_VIEW,
  },

  {
    name: ['note', 'list'],
    description: 'List notes',
    path: '/api/notes',
    options: [
      { flags: '--search <text>', description: 'filter by text', query: 'q' },
      STATUS,
      { flags: '--category <category>', description: 'filter by category', query: 'category', choices: ['system', 'project', 'team', 'audit', 'other'] },
      { flags: '--team <id>', description: 'filter by owner team id', query: 'teamId' },
      { flags: '--credential <id>', description: 'filter by credential id', query: 'credentialId' },
      PAGE,
      { flags: '--per-page <n>', description: 'items per page (max 100)', query: 'perPage' },
    ],
    list: {
      key: 'notes',
      columns: [
        ['ID', 'id'],
        ['TITLE', 'title'],
        ['CATEGORY', 'category'],
        ['STATUS', 'status'],
        ['UPDATED', 'updatedAt'],
      ],
    },
  },
  { name: ['note', 'get'], description: 'Show a note with its Markdown body', args: ['id'], path: '/api/notes/:id' },
  {
    name: ['note', 'history'],
    description: 'Show the change history of a note',
    args: ['id'],
    path: '/api/notes/:id/history',
    options: HISTORY_OPTIONS,
    list: HISTORY_VIEW,
  },

  {
    name: ['task', 'list'],
    description: 'List inventory tasks that need attention',
    path: '/api/tasks',
    options: [
      {
        flags: '--type <type>',
        description: 'filter by task type (default: all)',
        query: 'type',
        choices: [
          'all',
          'unlinked',
          'rotation_due',
          'note_unattached',
          'revoke_pending',
          'issuer_dead',
          'issuer_missing',
          'links_all_dead',
          'dead_key_deployed',
          'integration_disconnected',
          'archived_but_present',
        ],
      },
      { flags: '--my-task', description: 'only tasks assigned to you', query: 'myTask' },
    ],
    list: {
      key: 'tasks',
      columns: [
        ['TYPE', 'taskType'],
        ['CREDENTIAL', 'credentialId'],
        ['LOCATION', 'locationId'],
        ['SERVICE', 'serviceName'],
        ['IDENTIFIER', 'identifier'],
      ],
    },
  },
  {
    name: ['service', 'list'],
    description: 'List services with their key types and location types (the ids used by other commands)',
    path: '/api/settings/services',
    list: {
      key: 'services',
      columns: [
        ['ID', 'id'],
        ['NAME', 'name'],
        ['PRESET', 'isPreset'],
      ],
    },
  },
  {
    name: ['team', 'list'],
    description: 'List teams',
    path: '/api/teams',
    list: {
      key: 'items',
      columns: [
        ['ID', 'id'],
        ['NAME', 'name'],
        ['DESCRIPTION', 'description'],
      ],
    },
  },
  {
    name: ['user', 'list'],
    description: 'List users in the organization',
    path: '/api/users',
    list: {
      key: 'items',
      columns: [
        ['ID', 'id'],
        ['NAME', 'name'],
        ['EMAIL', 'email'],
        ['ROLE', 'role'],
      ],
    },
  },

  {
    name: ['integration', 'list'],
    description: 'List connected integrations',
    path: '/api/integrations',
    list: {
      key: 'integrations',
      columns: [
        ['ID', 'id'],
        ['TYPE', 'type'],
        ['NAME', 'displayName'],
        ['STATUS', 'status'],
      ],
    },
  },
  {
    name: ['integration', 'get'],
    description: 'Show a connected integration',
    args: ['id'],
    path: '/api/integrations',
    pickFromList: { key: 'integrations', as: 'integration' },
  },
  {
    name: ['integration', 'scan-logs'],
    description: 'List the scan history of an integration',
    args: ['id'],
    path: '/api/integrations/:id/scan-logs',
    options: [
      { flags: '--limit <n>', description: 'number of items (max 50)', query: 'limit' },
      { flags: '--cursor <cursor>', description: 'nextCursor of the previous page', query: 'cursor' },
    ],
    list: {
      key: 'items',
      columns: [
        ['ID', 'id'],
        ['STATUS', 'status'],
        ['TRIGGER', 'trigger'],
        ['STARTED', 'startedAt'],
        ['FINISHED', 'finishedAt'],
        ['FOUND', 'locationsFound'],
        ['ERROR', 'errorMessage'],
      ],
    },
  },
  {
    name: ['integration', 'scan-log'],
    description: 'Show the details of a scan',
    args: ['id', 'logId'],
    path: '/api/integrations/:id/scan-logs/:logId',
  },
]
