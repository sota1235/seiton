import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { LEAK_KEY_KIND_INFO } from '@seiton/shared'
import { db } from '../index'
import { leakFindings } from '../schema/leak-findings'
import { organizations } from '../schema/organizations'
import { users } from '../schema/users'
import { loadLeakedKeys, type LeakedKey } from './leak-task-service'
import { resolveEffectiveMetadataBulk } from './note-service'

export type LeakToNotify = {
  organizationId: string
  leakId: string
  identifier: string
  state: 'active' | 'unregistered' | 'not_connected'
  /** 台帳の Credential。なければ null */
  credential: { id: string; name: string | null } | null
  serviceName: string
  keyTypeName: string
  /** 最後に見つかった場所のリポジトリ */
  repository: string
  placeCount: number
  /** Credential の管理チーム。台帳になければ空 */
  ownerTeamIds: string[]
  /** DM を送る管理者。組織で「管理者への DM」を有効にしていなければ空 */
  admins: { userId: string; email: string }[]
}

type NotifiableKey = LeakedKey & { state: LeakToNotify['state'] }

/** 失効・無効化を確かめられたものと、対応不要にしたものは知らせない */
const isNotifiable = (key: LeakedKey): key is NotifiableKey =>
  key.dismissal === null && key.state !== 'resolved' && key.state !== 'inactive'

/** 1 つのクエリに渡すキーの数。偽の漏洩を大量に取り込まれても、パラメーターの上限（65,534）を超えないようにする */
const CHUNK_SIZE = 1000

function chunk<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / CHUNK_SIZE) }, (_, i) =>
    items.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
  )
}

export type PendingLeaks = { organizationId: string; identifiers: string[] }

/**
 * since 以降に初めて見つかり、まだ Slack に知らせていないキーを、組織ごとに返す
 * （docs/specs/spec-leak-matching.md §7）。知らせるべき状態かどうかは loadLeaksToNotify で決める
 */
export async function listPendingLeaks(since: Date): Promise<PendingLeaks[]> {
  const rows = await db
    .select({ organizationId: leakFindings.organizationId, identifier: leakFindings.identifier })
    .from(leakFindings)
    .groupBy(leakFindings.organizationId, leakFindings.identifier)
    .having(and(
      sql`min(${leakFindings.firstDetectedAt}) >= ${sql.param(since, leakFindings.firstDetectedAt)}`,
      sql`count(${leakFindings.notifiedAt}) = 0`,
    ))
  const byOrganization = new Map<string, string[]>()
  for (const { organizationId, identifier } of rows) {
    const identifiers = byOrganization.get(organizationId)
    if (identifiers) identifiers.push(identifier)
    else byOrganization.set(organizationId, [identifier])
  }
  return [...byOrganization].map(([organizationId, identifiers]) => ({ organizationId, identifiers }))
}

/** 知らせるべき状態のキーを、宛先とともに返す */
export async function loadLeaksToNotify({ organizationId, identifiers }: PendingLeaks): Promise<LeakToNotify[]> {
  const result: LeakToNotify[] = []
  for (const part of chunk([...identifiers].sort())) result.push(...(await loadChunk(organizationId, part)))
  return result
}

async function loadChunk(organizationId: string, identifiers: string[]): Promise<LeakToNotify[]> {
  const keys = (await loadLeakedKeys(organizationId, identifiers)).filter(isNotifiable)
  const { credentials } = await resolveEffectiveMetadataBulk(keys.flatMap((key) => key.credentialIds), organizationId)
  // 同じ ID の Credential が複数あれば、どちらの管理者・管理チームにも知らせる
  const owners = keys.map((key) => {
    const metadata = key.credentialIds.flatMap((id) => credentials.get(id) ?? [])
    return {
      ownerTeamIds: [...new Set(metadata.flatMap((m) => m.ownerTeamIds))],
      adminUserIds: [...new Set(metadata.flatMap((m) => m.adminUserIds))],
    }
  })
  const recipients = await listDmRecipients(organizationId, owners.flatMap((owner) => owner.adminUserIds))

  return keys
    .map((key, index) => ({
      organizationId,
      leakId: key.leakId,
      identifier: key.identifier,
      state: key.state,
      credential: key.match && { id: key.match.credentialId, name: key.match.credentialName },
      serviceName: key.match?.serviceName ?? LEAK_KEY_KIND_INFO[key.kind].serviceName,
      keyTypeName: key.match?.keyTypeName ?? LEAK_KEY_KIND_INFO[key.kind].keyTypeName,
      repository: key.repository,
      placeCount: key.placeCount,
      ownerTeamIds: owners[index]!.ownerTeamIds,
      admins: recipients.filter(({ userId }) => owners[index]!.adminUserIds.includes(userId)),
    }))
    .sort((a, b) => a.identifier.localeCompare(b.identifier))
}

/** 「管理者への DM」を有効にした組織に在籍している人だけに絞る */
async function listDmRecipients(organizationId: string, userIds: string[]) {
  if (userIds.length === 0) return []
  return db
    .select({ userId: users.id, email: users.email })
    .from(users)
    .innerJoin(organizations, eq(organizations.id, users.organizationId))
    .where(and(
      eq(users.organizationId, organizationId),
      inArray(users.id, userIds),
      isNull(users.removedAt),
      eq(organizations.deadlineDmEnabled, true),
    ))
}

/** 知らせたことを記録する。同じキーは、別の場所で見つかってももう知らせない */
export async function markLeaksNotified(organizationId: string, identifiers: string[]): Promise<void> {
  const notifiedAt = new Date()
  for (const part of chunk(identifiers)) {
    await db
      .update(leakFindings)
      .set({ notifiedAt })
      .where(and(eq(leakFindings.organizationId, organizationId), inArray(leakFindings.identifier, part)))
  }
}
