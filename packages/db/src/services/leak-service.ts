import { createHash } from 'node:crypto'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { LeakFindingInput, LeakSource } from '@seiton/shared'
import { db } from '../index'
import type { HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { identityCredentials } from '../schema/identity-credentials'
import { leakFindings } from '../schema/leak-findings'

export type ImportLeakFindingsParams = {
  organizationId: string
  actor: HumanActor
  source: LeakSource
  findings: LeakFindingInput[]
}

export type ImportLeakFindingsResult = {
  /** 新しく見つかった場所の数 */
  created: number
  /** 取り込み済みの場所の数 */
  updated: number
  /** 送られたキーごとの、台帳にあるかどうか（アーカイブ済みも「ある」とする） */
  keys: { identifier: string; inInventory: boolean }[]
}

/**
 * 漏洩したキーの場所を取り込む（docs/specs/spec-leak-matching.md §2）。
 * 同じ場所を何度送っても行は増やさず、最後に見つけた日時・コミット・行番号だけを更新する
 */
export async function importLeakFindings(params: ImportLeakFindingsParams): Promise<ImportLeakFindingsResult> {
  const { organizationId, actor, source, findings } = params
  const now = new Date()

  // 1 つの INSERT で同じ行を 2 度更新できないため、同じ場所は 1 件にまとめる
  const byPlace = new Map<string, typeof leakFindings.$inferInsert>()
  for (const { kind, ...finding } of findings) {
    const pathHash = createHash('sha256').update(finding.path, 'utf8').digest('hex')
    const place = [finding.identifier, finding.repository, pathHash].join(' ')
    if (byPlace.has(place)) continue
    byPlace.set(place, {
      ...finding,
      id: createId(),
      organizationId,
      keyKind: kind,
      pathHash,
      source,
      firstDetectedAt: now,
      lastDetectedAt: now,
    })
  }
  // 同時に取り込んでも、行のロックを同じ順で取ってデッドロックを避ける
  const rows = [...byPlace.keys()].sort().map((place) => byPlace.get(place)!)
  const identifiers = [...new Set(rows.map((row) => row.identifier))]
  if (rows.length === 0) return { created: 0, updated: 0, keys: [] }

  return db.transaction(async (tx) => {
    const saved = await tx
      .insert(leakFindings)
      .values(rows)
      .onConflictDoUpdate({
        target: [leakFindings.organizationId, leakFindings.identifier, leakFindings.repository, leakFindings.pathHash],
        set: {
          line: sql`excluded.line`,
          commitSha: sql`excluded.commit_sha`,
          // 古い CLI はホストを送らない。分かっているものを消さない
          repositoryHost: sql`COALESCE(excluded.repository_host, ${leakFindings.repositoryHost})`,
          source: sql`excluded.source`,
          lastDetectedAt: sql`excluded.last_detected_at`,
        },
      })
      .returning({ id: leakFindings.id })
    // 既存の行は元の ID のまま返る
    const newIds = new Set(rows.map((row) => row.id))
    const created = saved.filter((row) => newIds.has(row.id)).length
    const updated = saved.length - created

    const known = await tx
      .select({ identifier: identityCredentials.identifierHint })
      .from(identityCredentials)
      .where(
        and(
          eq(identityCredentials.organizationId, organizationId),
          inArray(identityCredentials.identifierHint, identifiers),
        ),
      )
    const knownIdentifiers = new Set(known.map((row) => row.identifier))

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.LEAK_IMPORT,
        resourceType: RESOURCE_TYPES.ORGANIZATION,
        resourceId: organizationId,
        after: { source, created, updated },
      },
      tx,
    )
    return {
      created,
      updated,
      keys: identifiers.map((identifier) => ({ identifier, inInventory: knownIdentifiers.has(identifier) })),
    }
  })
}
