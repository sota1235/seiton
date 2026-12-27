import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, sql } from 'drizzle-orm'
import {
  auditLogs,
  countUnlinkedTasks,
  db,
  deleteTeam,
  getUnlinkedTasks,
  identityLocations,
  integrations,
  locationAdmins,
  locationTypes,
  organizations,
  removeUser,
  services,
  teamMembers,
  teams,
  users,
} from '@seiton/db'
import type { OwnerLabel, OwnerLabelKeys } from '@seiton/shared'
import { applyOwnerLabels, loadOwnerDirectory } from './location-owners'
import { createScanLogCollector } from './scan-log-collector'

/** ラベルからのオーナーチーム・管理者の設定を、実 DB で確かめる */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

const KEYS: OwnerLabelKeys = { team: 'team', admin: 'owner' }

async function createFixture() {
  const [organizationId, serviceId, typeId, integrationId, teamId] = Array.from({ length: 5 }, () => createId()) as [
    string, string, string, string, string,
  ]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'itest' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'itest' })
  await db.insert(integrations).values({ id: integrationId, organizationId, type: 'gcp', displayName: 'itest', config: {} })
  await db.insert(teams).values({ id: teamId, organizationId, name: 'Platform Team' })
  const addUser = async (name: string, role: 'admin' | 'member' = 'member') => {
    const id = createId()
    await db.insert(users).values({ id, organizationId, email: `${name}@${organizationId}.example.com`, name, role })
    return id
  }
  const addLocation = async (identifier: string) => {
    const id = createId()
    await db
      .insert(identityLocations)
      .values({ id, organizationId, integrationId, serviceId, typeId, identifier, path: identifier })
    return id
  }
  const apply = async (
    labels: Record<string, OwnerLabel[]>,
    keys = KEYS,
    /** Location を書き込んでいる間に起きること */
    duringScan?: (tx: Tx) => Promise<void>,
  ) => {
    const collector = createScanLogCollector()
    await db.transaction(async (tx) => {
      const directory = await loadOwnerDirectory(tx, organizationId, keys)
      await duringScan?.(tx)
      await applyOwnerLabels(tx, collector, {
        organizationId,
        integrationId,
        keys,
        directory,
        labelsByIdentifier: new Map(Object.entries(labels)),
      })
    })
    return { messages: collector.drain().map((entry) => entry.message), hasWarnings: collector.hasWarnings() }
  }
  return {
    organizationId,
    teamId,
    boss: await addUser('boss', 'admin'),
    taro: await addUser('taro.yamada'),
    hana: await addUser('hana'),
    locationId: await addLocation('a'),
    addLocation,
    apply,
  }
}

const team = (value: string) => ({ key: 'team', value })
const owner = (value: string) => ({ key: 'owner', value })

async function ownersOf(locationId: string) {
  const location = await db.query.identityLocations.findFirst({
    where: eq(identityLocations.id, locationId),
    with: { admins: true },
  })
  return {
    teamId: location!.ownerTeamId,
    admins: Object.fromEntries(location!.admins.map((row) => [row.userId, row.source])),
  }
}

/** 別の接続が、このトランザクションのロックを待つ状態になるまで待つ */
async function waitForLockWaiter(tx: Tx) {
  const [scan] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)
  await vi.waitFor(
    async () => {
      // pg_stat_activity はトランザクションの中では同じ内容を返し続けるため、外から見る
      const rows = await db.execute(
        sql`select 1 from pg_stat_activity where ${scan!.pid}::int = any(pg_blocking_pids(pid))`,
      )
      expect(rows.length).toBe(1)
    },
    { timeout: 5000 },
  )
}

describe('applyOwnerLabels（実 DB）', () => {
  let f: Awaited<ReturnType<typeof createFixture>>
  beforeEach(async () => {
    f = await createFixture()
  })

  const auditCount = async () =>
    (
      await db.query.auditLogs.findMany({
        where: and(eq(auditLogs.organizationId, f.organizationId), eq(auditLogs.resourceId, f.locationId)),
      })
    ).length

  it('ラベルからチームと管理者を設定し、変わらなければ 2 回目は何も書かない', async () => {
    const labels = { a: [team('platform-team'), owner('taro_yamada')] }
    await f.apply(labels)
    expect(await ownersOf(f.locationId)).toEqual({ teamId: f.teamId, admins: { [f.taro]: 'label' } })
    expect(await auditCount()).toBe(2)

    expect((await f.apply(labels)).messages).toEqual([])
    expect(await auditCount()).toBe(2)
  })

  it('ラベルが変わると追随し、人が追加した管理者は外さない', async () => {
    await db.insert(locationAdmins).values({ id: createId(), locationId: f.locationId, userId: f.boss })
    await f.apply({ a: [team('platform-team'), owner('taro_yamada')] })
    await f.apply({ a: [owner('hana')] })
    expect(await ownersOf(f.locationId)).toEqual({ teamId: null, admins: { [f.boss]: 'manual', [f.hana]: 'label' } })
  })

  it('人が追加した管理者をラベルでも指定した場合、ラベルを外しても残る', async () => {
    await db.insert(locationAdmins).values({ id: createId(), locationId: f.locationId, userId: f.taro })
    await f.apply({ a: [owner('taro_yamada')] })
    await f.apply({ a: [] })
    expect((await ownersOf(f.locationId)).admins).toEqual({ [f.taro]: 'manual' })
  })

  it('キーを空にすると、ラベルから設定した分だけを外す', async () => {
    await f.apply({ a: [team('platform-team'), owner('hana')] })
    await f.apply({ a: [team('platform-team'), owner('hana')] }, { team: null, admin: null })
    expect(await ownersOf(f.locationId)).toEqual({ teamId: null, admins: {} })
  })

  it('スキャンで見えなかった Location には触れない', async () => {
    const unseen = await f.addLocation('b')
    await f.apply({ a: [], b: [team('platform-team')] })
    await f.apply({ a: [] })
    expect((await ownersOf(unseen)).teamId).toBe(f.teamId)
  })

  it('別の組織のチームとユーザーには割り当てない', async () => {
    const other = await createFixture()
    await db.insert(teams).values({ id: createId(), organizationId: other.organizationId, name: 'Other Only' })
    const result = await f.apply({ a: [team('other-only'), owner(`hana@${other.organizationId}.example.com`)] })
    expect(await ownersOf(f.locationId)).toEqual({ teamId: null, admins: {} })
    expect(result.messages).toHaveLength(2)
  })

  it('決められない値は、警告にせず件数をまとめて履歴に残す', async () => {
    await f.addLocation('b')
    const result = await f.apply({ a: [owner('nobody')], b: [owner('nobody')] })
    expect(result.hasWarnings).toBe(false)
    expect(result.messages).toEqual([expect.stringMatching(/「nobody」.*Location 2 件/)])
  })

  it('組織から外した人の分は操作した人が引き継ぎ、次のスキャンでも残る', async () => {
    const labels = { a: [owner('taro_yamada')] }
    await f.apply(labels)
    await removeUser({
      targetUserId: f.taro,
      organizationId: f.organizationId,
      actor: { actorType: 'user', actorId: f.boss },
    })
    await f.apply(labels)
    expect((await ownersOf(f.locationId)).admins).toEqual({ [f.boss]: 'manual' })
  })

  it('アノテーションの値は履歴に残さず、確かめる Location を示す', async () => {
    const { messages } = await f.apply({ a: [{ ...owner('sk-secret'), confidential: true }] })
    expect(messages).toEqual([expect.stringMatching(/^アノテーション「owner」.*（a など、Location 1 件）/)])
    expect(messages.join()).not.toContain('sk-secret')
  })

  it('スキャンの書き込み中にチームを削除しても、どちらも失敗しない', async () => {
    const labels = { a: [team('platform-team')] }
    await f.apply(labels)
    let deletion: Promise<void> | undefined
    await f.apply(labels, KEYS, async (tx) => {
      await tx.update(identityLocations).set({ lastSeenAt: new Date() }).where(eq(identityLocations.id, f.locationId))
      deletion = deleteTeam({
        teamId: f.teamId,
        organizationId: f.organizationId,
        actor: { actorType: 'user', actorId: f.boss },
      })
      await waitForLockWaiter(tx)
    })
    await deletion
    expect((await ownersOf(f.locationId)).teamId).toBeNull()
  })

  it('スキャンの書き込み中にラベルの管理者を組織から外しても、操作した人が引き継ぐ', async () => {
    await f.apply({ a: [owner('hana')] })
    let removal: Promise<void> | undefined
    await f.apply({ a: [owner('taro_yamada')] }, KEYS, async (tx) => {
      removal = removeUser({
        targetUserId: f.taro,
        organizationId: f.organizationId,
        actor: { actorType: 'user', actorId: f.boss },
      })
      await waitForLockWaiter(tx)
    })
    await removal
    expect((await ownersOf(f.locationId)).admins).toEqual({ [f.boss]: 'manual' })
  })

  it('オーナーチームのメンバーの「自分のタスク」に出て、管理者を兼ねていても重複しない', async () => {
    const tasksOf = async (userId: string) => {
      const [tasks, count] = await Promise.all([
        getUnlinkedTasks(f.organizationId, userId),
        countUnlinkedTasks(f.organizationId, userId),
      ])
      expect(count).toBe(tasks.length)
      return tasks.map((task) => task.locationId)
    }
    await db.insert(teamMembers).values({ id: createId(), teamId: f.teamId, userId: f.hana })
    await f.apply({ a: [team('platform-team'), owner('hana')] })
    expect(await tasksOf(f.hana)).toEqual([f.locationId])
    expect(await tasksOf(f.taro)).toEqual([])
    await f.apply({ a: [team('platform-team')] })
    expect(await tasksOf(f.hana)).toEqual([f.locationId])
  })

  it('オーナーチームになっているチームも削除できる', async () => {
    await f.apply({ a: [team('platform-team')] })
    await deleteTeam({
      teamId: f.teamId,
      organizationId: f.organizationId,
      actor: { actorType: 'user', actorId: f.boss },
    })
    expect((await ownersOf(f.locationId)).teamId).toBeNull()
  })
})
