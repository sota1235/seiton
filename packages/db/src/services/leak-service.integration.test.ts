import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import type { LeakFindingInput } from '@seiton/shared'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  identityCredentials,
  importLeakFindings,
  leakFindings,
  organizations,
  services,
  users,
} from '../index'

/** 一意インデックスと ON CONFLICT が要なので、実 DB で確かめる */

const KNOWN = `AKIA${'K'.repeat(16)}`
const UNKNOWN = `AKIA${'U'.repeat(16)}`

async function setupOrg(identifierHint?: string) {
  const id = createId()
  const organizationId = `org-${id}`.slice(0, 36)
  const [userId, serviceId, keyTypeId] = [createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values({ id: userId, organizationId, email: `${id}@example.com`, name: 'itest' })
  if (identifierHint) {
    await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
    await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'Key' })
    await db.insert(identityCredentials).values({ id: createId(), organizationId, serviceId, keyTypeId, identifierHint })
  }
  return { organizationId, actor: { actorType: 'user' as const, actorId: userId } }
}

const finding = (over: Partial<LeakFindingInput> = {}): LeakFindingInput => ({
  kind: 'aws_access_key',
  identifier: KNOWN,
  repository: 'owner/repo',
  path: '.env',
  line: 1,
  commitSha: 'a'.repeat(40),
  ...over,
})

const rowsOf = (organizationId: string) =>
  db.select().from(leakFindings).where(eq(leakFindings.organizationId, organizationId))

describe('importLeakFindings', () => {
  let org: Awaited<ReturnType<typeof setupOrg>>
  beforeEach(async () => {
    org = await setupOrg(KNOWN)
  })
  const run = (findings: LeakFindingInput[], target = org) =>
    importLeakFindings({ ...target, source: 'gitleaks', findings })

  it('場所を保存し、キーごとに台帳にあるかを返す', async () => {
    const result = await run([finding(), finding({ path: 'b' }), finding({ identifier: UNKNOWN })])

    expect(result).toMatchObject({ created: 3, updated: 0 })
    expect(result.keys).toHaveLength(2)
    expect(result.keys).toContainEqual({ identifier: KNOWN, inInventory: true })
    expect(result.keys).toContainEqual({ identifier: UNKNOWN, inInventory: false })
    expect(await rowsOf(org.organizationId)).toHaveLength(3)
  })

  it('同じ場所を送り直しても増やさず、最初に見つけた日時を残す', async () => {
    await run([finding()])
    const [before] = await rowsOf(org.organizationId)
    const result = await run([finding({ line: 9, commitSha: 'b'.repeat(40) }), finding({ path: 'new' })])

    expect(result).toMatchObject({ created: 1, updated: 1 })
    const after = (await rowsOf(org.organizationId)).find((row) => row.id === before!.id)!
    expect(after).toMatchObject({ line: 9, commitSha: 'b'.repeat(40), firstDetectedAt: before!.firstDetectedAt })
    expect(after.lastDetectedAt.getTime()).toBeGreaterThanOrEqual(before!.lastDetectedAt.getTime())
  })

  it('ホストを送らない古い CLI で取り込み直しても、分かっているホストを消さない', async () => {
    await run([finding({ repositoryHost: 'github.com' })])
    await run([finding()])
    expect(await rowsOf(org.organizationId)).toMatchObject([{ repositoryHost: 'github.com' }])
  })

  it('ホストが分からなかった場所は、後から分かれば埋め、新しい場所として数えない', async () => {
    await run([finding()])
    expect(await run([finding({ repositoryHost: 'github.com' })])).toMatchObject({ created: 0, updated: 1 })
    expect(await rowsOf(org.organizationId)).toMatchObject([{ repositoryHost: 'github.com' }])
  })

  it('別のホストにある同じ名前のリポジトリは、別の場所として扱う', async () => {
    await run([finding({ repositoryHost: 'git.example.com' })])
    expect(await run([finding({ repositoryHost: 'github.com' })])).toMatchObject({ created: 1, updated: 0 })
    expect(await rowsOf(org.organizationId)).toHaveLength(2)
  })

  it('同時に取り込んでも失敗せず、重複しない', async () => {
    await Promise.all([run([finding()]), run([finding({ repositoryHost: 'github.com' })]), run([finding()])])
    expect(await rowsOf(org.organizationId)).toHaveLength(1)
  })

  it('1 回の取り込みに同じ場所が重なっていても失敗しない', async () => {
    expect(await run([finding(), finding({ line: 5 })])).toMatchObject({ created: 1, updated: 0 })
  })

  it('インデックスの上限を超える長さのパスも保存できる', async () => {
    const path = Array.from({ length: 2048 }, (_, i) => String.fromCodePoint(0x4e00 + ((i * 7919) % 20000))).join('')
    expect(await run([finding({ path })])).toMatchObject({ created: 1 })
  })

  it('ほかの組織の台帳や取り込み結果とは混ざらない', async () => {
    await run([finding()])
    const other = await setupOrg()

    expect(await run([finding()], other)).toEqual({
      created: 1,
      updated: 0,
      keys: [{ identifier: KNOWN, inInventory: false }],
    })
    expect(await rowsOf(org.organizationId)).toHaveLength(1)
  })

  it('監査ログには件数だけを残す', async () => {
    await run([finding()])
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.organizationId, org.organizationId))
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      action: 'leak.import',
      actorId: org.actor.actorId,
      after: { source: 'gitleaks', created: 1, updated: 0 },
    })
  })
})
