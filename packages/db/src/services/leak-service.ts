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

const placeKey = (place: { identifier: string; repository: string; pathHash: string }) =>
  [place.identifier, place.repository, place.pathHash].join(' ')

/**
 * 漏洩したキーの場所を取り込む（docs/specs/spec-leak-matching.md §2）。
 * 同じ場所を何度送っても行は増やさず、最後に見つけた日時・コミット・行番号だけを更新する
 */
export async function importLeakFindings(params: ImportLeakFindingsParams): Promise<ImportLeakFindingsResult> {
  const { organizationId, actor, source, findings } = params
  const now = new Date()

  if (findings.length === 0) return { created: 0, updated: 0, keys: [] }
  const identifiers = [...new Set(findings.map((finding) => finding.identifier))]

  return db.transaction(async (tx) => {
    // 取り込み済みの行を見てから書くため、組織ごとに 1 つずつ処理する
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`leak-import:${organizationId}`}))`)
    const existing = await tx
      .select({
        id: leakFindings.id,
        identifier: leakFindings.identifier,
        repository: leakFindings.repository,
        repositoryHost: leakFindings.repositoryHost,
        pathHash: leakFindings.pathHash,
      })
      .from(leakFindings)
      .where(and(eq(leakFindings.organizationId, organizationId), inArray(leakFindings.identifier, identifiers)))
    // ホストを除いた場所ごとの、取り込み済みのホストと行の ID
    const hostsByPlace = new Map<string, Map<string, string>>()
    for (const row of existing) {
      const place = placeKey(row)
      hostsByPlace.set(place, (hostsByPlace.get(place) ?? new Map<string, string>()).set(row.repositoryHost, row.id))
    }

    // 1 つの INSERT で同じ行を 2 度更新できないため、同じ場所は 1 件にまとめる
    const byPlace = new Map<string, typeof leakFindings.$inferInsert>()
    for (const { kind, repositoryHost, ...finding } of findings) {
      const pathHash = createHash('sha256').update(finding.path, 'utf8').digest('hex')
      const place = placeKey({ ...finding, pathHash })
      const hosts = hostsByPlace.get(place) ?? new Map<string, string>()
      // ホストが分からないものは、同じ場所とみなせる行があればそれに合わせる
      const host = repositoryHost ?? [...hosts.keys()].sort().at(-1) ?? ''
      const unknownHostRow = hosts.get('')
      if (host !== '' && unknownHostRow && !hosts.has(host)) {
        // 以前はホストが分からなかった場所。新しい場所として数えず、ホストを埋める
        await tx.update(leakFindings).set({ repositoryHost: host }).where(eq(leakFindings.id, unknownHostRow))
        hosts.delete('')
        hosts.set(host, unknownHostRow)
      }
      const key = `${host} ${place}`
      if (byPlace.has(key)) continue
      byPlace.set(key, {
        ...finding,
        id: createId(),
        organizationId,
        keyKind: kind,
        repositoryHost: host,
        pathHash,
        source,
        firstDetectedAt: now,
        lastDetectedAt: now,
      })
    }
    const rows = [...byPlace.values()]

    const saved = await tx
      .insert(leakFindings)
      .values(rows)
      .onConflictDoUpdate({
        target: [
          leakFindings.organizationId,
          leakFindings.identifier,
          leakFindings.repositoryHost,
          leakFindings.repository,
          leakFindings.pathHash,
        ],
        set: {
          line: sql`excluded.line`,
          commitSha: sql`excluded.commit_sha`,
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
