/**
 * 接続先で付けたラベル（Google Cloud のラベルとアノテーション、AWS と 1Password のタグ）から、
 * Location のオーナーチームと管理者を決めるための設定と照合（ADR 031）
 */

/** ラベルを読み取れるインテグレーション。GitHub・Cloudflare・Devin のシークレットにはラベルを付けられない */
export const OWNER_LABEL_INTEGRATION_TYPES = ['gcp', 'aws', 'onepassword'] as const

export function supportsOwnerLabels(type: string): boolean {
  return (OWNER_LABEL_INTEGRATION_TYPES as readonly string[]).includes(type)
}

/** AWS のタグキーの上限（128 文字）に合わせる。Google Cloud のラベルは 63 文字 */
export const OWNER_LABEL_KEY_MAX_LENGTH = 128

/** どのキーのラベルを読むか。null は自動で設定しない */
export type OwnerLabelKeys = { team: string | null; admin: string | null }

/**
 * 設定するときの初期値。接続先でほかの用途に付けた `team` や `owner` のラベルと混ざらないよう、
 * seiton 用と分かる名前にする
 */
export const DEFAULT_OWNER_LABEL_KEYS = { team: 'seiton-team', admin: 'seiton-owner' } as const

function normalizeKey(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const key = value.trim()
  return key === '' || key.length > OWNER_LABEL_KEY_MAX_LENGTH ? null : key
}

/** integrations.config から読み取る。未設定や不正な値は null */
export function ownerLabelKeysFromConfig(config: unknown): OwnerLabelKeys {
  const record = (config ?? {}) as Record<string, unknown>
  return { team: normalizeKey(record['teamLabelKey']), admin: normalizeKey(record['adminLabelKey']) }
}

export type OwnerLabel = {
  key: string
  value: string
  /** 値を記録に残さない。何でも書ける欄（Google Cloud のアノテーション）には、キーの値が紛れていることがある */
  confidential?: boolean
}

/**
 * 1Password のタグにはキーと値の区別がないため、「team/platform」「team:platform」「team=platform」を
 * キー team、値 platform として読む。「/」は 1Password がタグの階層に使う区切り
 */
export function ownerLabelsFromTags(tags: string[], keys: OwnerLabelKeys): OwnerLabel[] {
  return [keys.team, keys.admin]
    .filter((key) => key !== null)
    .flatMap((key) =>
      tags
        .filter((tag) => tag.toLowerCase().startsWith(key.toLowerCase()) && /^[/:=]/.test(tag.slice(key.length)))
        .map((tag) => ({ key, value: tag.slice(key.length + 1) })),
    )
}

/**
 * Google Cloud のラベルの値には小文字・数字・「_」「-」しか使えず、「Platform Team」や
 * 「taro.yamada@example.com」をそのまま書けない。記号の違いを無視して比べられる形にする
 */
function toSlug(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
}

const toExact = (value: string) => value.normalize('NFKC').trim().toLowerCase()

export type OwnerDirectory = {
  teams: { id: string; name: string }[]
  users: { id: string; email: string }[]
}

export type UnresolvedOwnerLabel = {
  key: string
  /** 記録に残さない値は null */
  value: string | null
  reason: 'not_found' | 'ambiguous'
}

export type ResolvedOwners = {
  teamId: string | null
  adminUserIds: string[]
  /** 一致するチーム・ユーザーがない、または 1 つに決まらない値 */
  unresolved: UnresolvedOwnerLabel[]
}

/** 緩い照合ほど後に置く。先の段階で見つかればそれを使い、同じ段階で複数に一致したら決めない */
function matchOne(stages: string[][]): { id: string } | { reason: UnresolvedOwnerLabel['reason'] } {
  for (const ids of stages) {
    if (ids.length === 1) return { id: ids[0]! }
    if (ids.length > 1) return { reason: 'ambiguous' }
  }
  return { reason: 'not_found' }
}

/** 照合用の索引を 1 度だけ作り、ラベルからオーナーチームと管理者を決める関数を返す */
export function createOwnerResolver(directory: OwnerDirectory, keys: OwnerLabelKeys) {
  const index = <T extends { id: string }>(items: T[], keyOf: (item: T) => string) => {
    const map = new Map<string, string[]>()
    for (const item of items) {
      const key = keyOf(item)
      if (key !== '') map.set(key, [...(map.get(key) ?? []), item.id])
    }
    return (key: string) => map.get(key) ?? []
  }
  const teamByName = index(directory.teams, (team) => toExact(team.name))
  const teamBySlug = index(directory.teams, (team) => toSlug(team.name))
  const userByEmail = index(directory.users, (user) => toExact(user.email))
  const userByEmailSlug = index(directory.users, (user) => toSlug(user.email))
  const userByLocalPart = index(directory.users, (user) => toSlug(user.email.split('@')[0]!))

  const findTeam = (value: string) => matchOne([teamByName(toExact(value)), teamBySlug(toSlug(value))])
  const findUser = (value: string) =>
    // メールアドレスとして書かれた値は、ドメイン違いの別人に当たらないよう完全一致だけで探す
    value.includes('@')
      ? matchOne([userByEmail(toExact(value))])
      : matchOne([userByEmailSlug(toSlug(value)), userByLocalPart(toSlug(value))])

  const valuesOf = (labels: OwnerLabel[], key: string | null) =>
    key === null
      ? []
      : labels
          .filter((label) => label.key.toLowerCase() === key.toLowerCase() && label.value.trim() !== '')
          .map((label) => ({ ...label, value: label.value.trim() }))

  return (labels: OwnerLabel[]): ResolvedOwners => {
    const unresolved: UnresolvedOwnerLabel[] = []
    const addUnresolved = (key: string, label: OwnerLabel, reason: UnresolvedOwnerLabel['reason']) =>
      unresolved.push({ key, value: label.confidential ? null : label.value, reason })

    // オーナーチームは 1 つなので、先に書かれたものから探して最初に決まったものを使う
    let teamId: string | null = null
    for (const label of valuesOf(labels, keys.team)) {
      const match = findTeam(label.value)
      if ('id' in match) {
        teamId = match.id
        break
      }
      addUnresolved(keys.team!, label, match.reason)
    }

    const adminUserIds = new Set<string>()
    for (const label of valuesOf(labels, keys.admin)) {
      for (const value of label.value.split(/[\s,;]+/).filter(Boolean)) {
        const match = findUser(value)
        if ('id' in match) adminUserIds.add(match.id)
        else addUnresolved(keys.admin!, { ...label, value }, match.reason)
      }
    }

    return { teamId, adminUserIds: [...adminUserIds], unresolved }
  }
}
