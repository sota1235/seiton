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

/**
 * since 以降に初めて見つかり、まだ Slack に知らせていないキー（docs/specs/spec-leak-matching.md §7）。
 * 全組織を対象にする
 */
export async function listLeaksToNotify(since: Date): Promise<LeakToNotify[]> {
  const pending = await db
    .select({ organizationId: leakFindings.organizationId, identifier: leakFindings.identifier })
    .from(leakFindings)
    .groupBy(leakFindings.organizationId, leakFindings.identifier)
    .having(and(
      sql`min(${leakFindings.firstDetectedAt}) >= ${sql.param(since, leakFindings.firstDetectedAt)}`,
      sql`count(${leakFindings.notifiedAt}) = 0`,
    ))
  const byOrganization = new Map<string, string[]>()
  for (const { organizationId, identifier } of pending) {
    byOrganization.set(organizationId, [...(byOrganization.get(organizationId) ?? []), identifier])
  }

  const result: LeakToNotify[] = []
  for (const [organizationId, identifiers] of byOrganization) {
    result.push(...(await loadLeaksToNotify(organizationId, identifiers)))
  }
  return result
}

async function loadLeaksToNotify(organizationId: string, identifiers: string[]): Promise<LeakToNotify[]> {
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
  if (identifiers.length === 0) return
  await db
    .update(leakFindings)
    .set({ notifiedAt: new Date() })
    .where(and(eq(leakFindings.organizationId, organizationId), inArray(leakFindings.identifier, identifiers)))
}
