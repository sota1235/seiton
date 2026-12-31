import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyCredentialSync,
  createCredential,
  credentialAdmins,
  credentialKeyTypes,
  credentialSyncRecords,
  db,
  identityCredentials,
  organizations,
  previewCredentialSync,
  services,
  users,
} from '../index'

const KEY_TYPE = 'Personal Access Token'

/** 画面にヒントが出ないページの候補（今の Notion のページはどちらもこの形） */
const candidate = (name: string) => ({
  externalId: `Workspace/${name}`, displayName: name, keyTypeName: KEY_TYPE, identifierHint: null, configUrl: null,
})

describe('拡張の同期（実 DB）', () => {
  let organizationId: string
  let userId: string
  let serviceId: string
  let keyTypeId: string

  beforeEach(async () => {
    ;[organizationId, userId, serviceId, keyTypeId] = [createId(), createId(), createId(), createId()]
    await db.insert(organizations).values({ id: organizationId, name: 'itest' })
    await db.insert(users).values({ id: userId, organizationId, email: `${userId}@example.com`, name: 'itest' })
    await db.insert(services).values({ id: serviceId, organizationId, name: 'Notion' })
    await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: KEY_TYPE })
  })

  type Scan = { source?: string; partial?: boolean }
  const params = (names: string[], { source = 'notion', partial }: Scan) => ({
    organizationId, servicePresetName: 'Notion', source, partial, candidates: names.map(candidate),
  })
  const preview = (names: string[], scan: Scan = {}) => previewCredentialSync(params(names, scan))
  const apply = (names: string[], scan: Scan & { approved?: string[] } = {}) =>
    applyCredentialSync({
      ...params(names, scan),
      actor: { actorType: 'user', actorId: userId },
      adapterVersion: 1,
      approvedExternalIds: (scan.approved ?? names).map((name) => `Workspace/${name}`),
    })
  const disappearedAt = async (name: string) => {
    const [record] = await db.select().from(credentialSyncRecords).where(and(
      eq(credentialSyncRecords.organizationId, organizationId),
      eq(credentialSyncRecords.externalId, `Workspace/${name}`),
    ))
    return record!.disappearedAt
  }

  it('登録した人を管理者にする', async () => {
    await apply(['A'])

    const admins = await db
      .select({ userId: credentialAdmins.userId })
      .from(credentialAdmins)
      .innerJoin(identityCredentials, eq(identityCredentials.id, credentialAdmins.credentialId))
      .where(eq(identityCredentials.organizationId, organizationId))
    expect(admins).toEqual([{ userId }])
  })

  it('何も承認しなくても消失を記録し、記録した後のプレビューには出さない', async () => {
    await apply(['A', 'B'])
    expect((await preview(['A'])).disappeared).toMatchObject([{ displayName: 'B' }])

    expect(await apply(['A'], { approved: [] })).toEqual({ created: 0, updated: 0, unchanged: 1, disappeared: 1 })

    expect(await disappearedAt('B')).toBeInstanceOf(Date)
    expect((await preview(['A'])).disappeared).toEqual([])
  })

  it('消失したキーが再び見つかれば差分として示し、承認の有無に関わらず消失を取り消す', async () => {
    await apply(['A', 'B'])
    await apply(['A'], { approved: [] })

    expect((await preview(['A', 'B'])).items[1]).toMatchObject({ disposition: 'update', changedFields: ['reappeared'] })
    await apply(['A', 'B'], { approved: [] })

    expect(await disappearedAt('B')).toBeNull()
  })

  it('読み取れない行があったスキャンでは、一覧にないキーを消失にしない', async () => {
    await apply(['A', 'B'])

    expect((await preview(['A'], { partial: true })).disappeared).toEqual([])
    expect(await apply(['A'], { partial: true })).toMatchObject({ disappeared: 0 })

    expect(await disappearedAt('B')).toBeNull()
  })

  describe('詳細ページからの同期', () => {
    const detail = (name: string) => ({ ...params([name], { partial: true }), detailPage: true })
    const applyDetail = (name: string) =>
      applyCredentialSync({
        ...detail(name), actor: { actorType: 'user', actorId: userId }, adapterVersion: 1,
        approvedExternalIds: [`Workspace/${name}`],
      })

    it('同期済みで名前が 1 つだけなら受け付ける（番号ではない # は同名とみなさない）', async () => {
      await apply(['A', 'A#x', 'AB#2'])
      expect((await previewCredentialSync(detail('A'))).items).toMatchObject([{ disposition: 'unchanged' }])
    })

    it('未同期のキーを新しく登録しない', async () => {
      await expect(previewCredentialSync(detail('A'))).rejects.toMatchObject({ code: 'NOT_SYNCED' })
      await expect(applyDetail('A')).rejects.toMatchObject({ code: 'NOT_SYNCED' })
    })

    it('同名のキーがあれば拒否し、片方がなくなれば受け付ける', async () => {
      await apply(['A', 'A#2'])
      await expect(previewCredentialSync(detail('A'))).rejects.toMatchObject({ code: 'AMBIGUOUS' })
      await expect(applyDetail('A')).rejects.toMatchObject({ code: 'AMBIGUOUS' })

      await apply(['A'])
      expect(await applyDetail('A')).toMatchObject({ unchanged: 1 })
    })
  })

  describe('設定ページのリンク', () => {
    const LIST = 'https://app.example.com/connections'
    const configUrl = async () =>
      (await db.select().from(identityCredentials).where(eq(identityCredentials.organizationId, organizationId)))[0]!.configUrl
    const syncWith = async (url: string) => {
      const scan = { ...params(['A'], { partial: true }), candidates: [{ ...candidate('A'), configUrl: url }] }
      const { items } = await previewCredentialSync(scan)
      await applyCredentialSync({
        ...scan, actor: { actorType: 'user', actorId: userId }, adapterVersion: 1, approvedExternalIds: ['Workspace/A'],
      })
      return items[0]!.changedFields
    }

    it('詳細ページのリンクに置き換え、一覧を同期しても戻さない', async () => {
      await syncWith(`${LIST}?spaceId=1`)
      expect(await syncWith(`${LIST}/id-1?spaceId=1`)).toEqual(['configUrl'])

      expect(await syncWith(`${LIST}?spaceId=1`)).toEqual([])
      expect(await configUrl()).toBe(`${LIST}/id-1?spaceId=1`)
    })

    it('消えたあとに同じ名前で見つかったキーは、作り直されたものかもしれないので一覧に戻す', async () => {
      await syncWith(`${LIST}/id-1`)
      await apply(['B'], { approved: [] })

      expect(await syncWith(LIST)).toEqual(['configUrl', 'reappeared'])
      expect(await configUrl()).toBe(LIST)
    })

    it.each([
      ['作り直して ID が変わった', `${LIST}/id-1`, `${LIST}/id-2`],
      ['ID の前方が同じ', `${LIST}/id-10`, `${LIST}/id-1`],
      ['クエリだけが違う', `${LIST}/?spaceId=1`, `${LIST}/?spaceId=2`],
      ['別のサイト', 'https://other.example.com/connections/id-1', LIST],
    ])('%s ときは置き換える', async (_, before, after) => {
      await syncWith(before)
      expect(await syncWith(after)).toEqual(['configUrl'])
      expect(await configUrl()).toBe(after)
    })
  })

  describe('ヒントが出ない候補の重複の疑い', () => {
    const dispositionOf = async (source: string) => (await preview(['A'], { source })).items[0]!.disposition

    it('手動で登録した同名の Credential を警告する', async () => {
      await createCredential({
        organizationId, serviceId, keyTypeId, name: 'A', createdByUserId: userId, actor: { actorType: 'user', actorId: userId },
      })
      expect(await dispositionOf('notion')).toBe('possible_duplicate')
    })

    it('別の種類のページから同期した同名の Credential も警告する', async () => {
      await apply(['A'], { source: 'notion-links' })
      expect(await dispositionOf('notion')).toBe('possible_duplicate')
    })

    it('ほかの人の同名の個人用トークンは、別のキーなので警告しない', async () => {
      await apply(['A'], { source: 'notion-pat:other' })
      expect(await dispositionOf(`notion-pat:${userId}`)).toBe('create')
    })
  })
})
