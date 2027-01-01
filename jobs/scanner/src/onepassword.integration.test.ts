import { describe, it, expect, beforeEach, vi } from 'vitest'
import { and, eq, isNotNull } from 'drizzle-orm'
import { db, identityLocations, onepasswordSyncTargets } from '@seiton/db'
import { createIntegrationFixture, locationPaths, type IntegrationFixture } from './integration-test-fixture'
import { createScanLogCollector } from './scan-log-collector'

/**
 * 1Password スキャナの実 DB 統合テスト。
 * 1Password の SDK の応答だけをモックし、取得する関数と DB への反映は本物を通す。
 * 取得の失敗で、台帳の Location や同期対象が「消えた」と扱われないことを確かめる。
 */

const state = vi.hoisted(() => ({
  /** Vault 名（ID を兼ねる）-> アイテム名（ID を兼ねる） */
  vaults: {} as Record<string, string[]>,
  failVaultList: false,
  failVaults: new Set<string>(),
  /** アイテムの ID -> 変更後のタイトル */
  titles: {} as Record<string, string>,
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readOnePasswordCredential: async () => ({
    serviceAccountToken: `ops_${Buffer.from(JSON.stringify({ signInAddress: 'itest.1password.com' })).toString('base64url')}`,
  }),
}))

vi.mock('@1password/sdk', () => ({
  createClient: async () => ({
    vaults: {
      list: async () => {
        if (state.failVaultList) throw new Error('vaults unavailable (itest)')
        return Object.keys(state.vaults).map((id) => ({ id, title: id }))
      },
    },
    items: {
      list: async (vaultId: string) => {
        if (state.failVaults.has(vaultId)) throw new Error('rate limited (itest)')
        return (state.vaults[vaultId] ?? []).map((id) => ({ id, title: state.titles[id] ?? id, vaultId, tags: ['seiton'] }))
      },
    },
  }),
}))

const { scanOnePasswordIntegration } = await import('./onepassword')

const scan = ({ integrationId, organizationId }: IntegrationFixture) =>
  scanOnePasswordIntegration(integrationId, organizationId, createScanLogCollector())

/** 1Password で見つからなくなったと記録された同期対象 */
async function missingItems({ integrationId }: IntegrationFixture): Promise<string[]> {
  const rows = await db.query.onepasswordSyncTargets.findMany({
    where: and(eq(onepasswordSyncTargets.integrationId, integrationId), isNotNull(onepasswordSyncTargets.missingSince)),
    orderBy: onepasswordSyncTargets.itemId,
  })
  return rows.map((row) => row.itemId)
}

/** Location の識別子 -> 名前 */
async function locationNames({ integrationId }: IntegrationFixture): Promise<Record<string, string | null>> {
  const rows = await db.query.identityLocations.findMany({ where: eq(identityLocations.integrationId, integrationId) })
  return Object.fromEntries(rows.map((row) => [row.identifier, row.name]))
}

describe('scanOnePasswordIntegration（実 DB）', () => {
  let fixture: IntegrationFixture

  beforeEach(async () => {
    state.vaults = { infra: ['infra-1', 'infra-2'], web: ['web-1', 'web-2'] }
    state.failVaultList = false
    state.failVaults.clear()
    state.titles = {}

    fixture = await createIntegrationFixture('onepassword')
    // 1 回目のスキャンで候補になったアイテムを承認すると、次のスキャンで Location になる
    await scan(fixture)
    await db
      .update(onepasswordSyncTargets)
      .set({ status: 'approved' })
      .where(eq(onepasswordSyncTargets.integrationId, fixture.integrationId))
    await scan(fixture)
  })

  it('消えたアイテムだけをアーカイブし、取得に失敗した Vault の Location は残す', async () => {
    state.vaults = { infra: ['infra-1'], web: ['web-1'] }
    state.failVaults.add('web')

    expect((await scan(fixture)).deleted).toBe(1)
    expect(await locationPaths(fixture)).toEqual({
      active: ['infra/infra-1', 'web/web-1', 'web/web-2'],
      archived: ['infra/infra-2'],
    })
    expect(await missingItems(fixture)).toEqual(['infra-2'])

    // 取得できるようになれば、消えていたものをアーカイブする
    state.failVaults.clear()
    await scan(fixture)
    expect((await locationPaths(fixture)).archived).toEqual(['infra/infra-2', 'web/web-2'])
    expect(await missingItems(fixture)).toEqual(['infra-2', 'web-2'])
  })

  it('名前を 1Password に合わせ、人が付けた名前は残す', async () => {
    const setName = (itemId: string, vaultId: string, name: string | null) =>
      db.update(identityLocations).set({ name }).where(and(
        eq(identityLocations.integrationId, fixture.integrationId),
        eq(identityLocations.identifier, `onepassword_vault_item:${vaultId}:${itemId}`),
      ))
    await setName('infra-2', 'infra', '本番デプロイ用')
    // 名前を入れるようになる前に作られた行
    await setName('web-1', 'web', null)
    state.titles = { 'infra-1': 'Renamed', 'infra-2': 'Renamed 2' }

    await scan(fixture)

    expect(await locationNames(fixture)).toEqual({
      'onepassword_vault_item:infra:infra-1': 'Vault Item: infra / Renamed',
      'onepassword_vault_item:infra:infra-2': '本番デプロイ用',
      'onepassword_vault_item:web:web-1': 'Vault Item: web / web-1',
      'onepassword_vault_item:web:web-2': 'Vault Item: web / web-2',
    })
  })

  it('Vault が見えなくなっても、権限を外されただけかもしれないため Location を残す', async () => {
    state.vaults = { infra: ['infra-1', 'infra-2'] }

    await scan(fixture)

    expect((await locationPaths(fixture)).archived).toEqual([])
    expect(await missingItems(fixture)).toEqual([])
  })

  it('Vault の一覧を取得できなければ、DB を触らずに中止する', async () => {
    state.failVaultList = true

    await expect(scan(fixture)).rejects.toThrow('vaults unavailable (itest)')

    expect((await locationPaths(fixture)).archived).toEqual([])
    expect(await missingItems(fixture)).toEqual([])
  })

  it('すべての Vault でアイテムを取得できなければ、DB を触らずに中止する', async () => {
    state.failVaults = new Set(['infra', 'web'])

    await expect(scan(fixture)).rejects.toThrow('対象の全 Vault')

    expect((await locationPaths(fixture)).archived).toEqual([])
    expect(await missingItems(fixture)).toEqual([])
  })
})
