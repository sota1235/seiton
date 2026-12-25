import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  getLocation: vi.fn(),
  getTeams: vi.fn(),
  getCredentialOptions: vi.fn(),
  viewsUpdate: vi.fn(),
}))

vi.mock('../views/enrichment-modal', () => ({
  buildEnrichmentModal: vi.fn().mockReturnValue({ type: 'modal', callback_id: 'enrichment_submit' }),
}))

import { registerEnrichmentServiceChange } from './enrichment-service-change'
import { buildEnrichmentModal } from '../views/enrichment-modal'
import type { WebApiClient } from '../client/web-api'

const LOCATION_DETAIL = {
  location: { id: 'loc-1', identifier: 'ghp_****abcd' },
  credential: null,
  unlinkedLocations: [],
}
const TEAMS = [{ id: 'team-1', name: 'Platform' }]
const SERVICES = [{ id: 'svc-1', name: 'GitHub', keyTypes: [{ id: 'kt-1', name: 'PAT' }] }]

function actionBody(privateMetadata: string) {
  return {
    type: 'block_actions',
    user: { id: 'U12345' },
    actions: [{ type: 'static_select', selected_option: { value: 'svc-1' } }],
    view: { id: 'V1', hash: 'hash-1', private_metadata: privateMetadata },
  }
}

describe('service_select handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>
  const client = { views: { update: mocks.viewsUpdate }, chat: { postMessage: vi.fn() } }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getLocation.mockResolvedValue(LOCATION_DETAIL)
    mocks.getTeams.mockResolvedValue({ items: TEAMS })
    mocks.getCredentialOptions.mockResolvedValue({ services: SERVICES })
    mocks.viewsUpdate.mockResolvedValue({ ok: true })

    const mockApp = {
      action: vi.fn((_actionId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }
    registerEnrichmentServiceChange(mockApp as never, {
      getLocation: mocks.getLocation,
      getTeams: mocks.getTeams,
      getCredentialOptions: mocks.getCredentialOptions,
    } as unknown as WebApiClient)
  })

  it('キャッシュがある場合は選択肢だけを取り直し、選んだサービスでモーダルを更新する', async () => {
    const privateMetadata = JSON.stringify({
      locationId: 'loc-1',
      cachedLocationDetail: LOCATION_DETAIL,
      cachedTeams: TEAMS,
    })
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({ ack, body: actionBody(privateMetadata), client })

    expect(ack).toHaveBeenCalled()
    expect(mocks.getLocation).not.toHaveBeenCalled()
    expect(mocks.getTeams).not.toHaveBeenCalled()
    // 操作対象の組織は渡さない（web が自身の設定で決める）
    expect(mocks.getCredentialOptions).toHaveBeenCalledWith()
    expect(buildEnrichmentModal).toHaveBeenCalledWith(LOCATION_DETAIL, privateMetadata, TEAMS, SERVICES, 'svc-1')
    expect(mocks.viewsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ view_id: 'V1', hash: 'hash-1' }),
    )
  })

  it('キャッシュが無い場合は Location とチームも取り直す（組織は渡さない）', async () => {
    const privateMetadata = JSON.stringify({ locationId: 'loc-1' })

    await handler({ ack: vi.fn().mockResolvedValue(undefined), body: actionBody(privateMetadata), client })

    expect(mocks.getLocation).toHaveBeenCalledWith('loc-1')
    expect(mocks.getTeams).toHaveBeenCalledWith()
    expect(mocks.getCredentialOptions).toHaveBeenCalledWith()
    expect(buildEnrichmentModal).toHaveBeenCalledWith(LOCATION_DETAIL, privateMetadata, TEAMS, SERVICES, 'svc-1')
  })

  it('以前のバージョンが開いたモーダル（organizationId 付き）でも動き、その組織は API に渡さない', async () => {
    const privateMetadata = JSON.stringify({ locationId: 'loc-1', organizationId: 'org-other', inboxItemId: 'inbox-1' })

    await handler({ ack: vi.fn().mockResolvedValue(undefined), body: actionBody(privateMetadata), client })

    expect(mocks.viewsUpdate).toHaveBeenCalledTimes(1)
    for (const mock of [mocks.getLocation, mocks.getTeams, mocks.getCredentialOptions]) {
      expect(JSON.stringify(mock.mock.calls)).not.toContain('org-other')
    }
  })

  it.each([
    ['JSON として不正', 'not json'],
    ['locationId が無い', JSON.stringify({ organizationId: 'org-1' })],
    ['locationId が文字列でない', JSON.stringify({ locationId: 123 })],
    ['null', 'null'],
  ])('private_metadata が%s場合は API を呼ばず、モーダルも更新しない', async (_label, privateMetadata) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({ ack: vi.fn().mockResolvedValue(undefined), body: actionBody(privateMetadata), client })

    expect(mocks.getCredentialOptions).not.toHaveBeenCalled()
    expect(mocks.viewsUpdate).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('Web API が失敗した場合、ユーザーにエラーを DM で通知する', async () => {
    mocks.getCredentialOptions.mockRejectedValue(new Error('API request failed: 500'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      body: actionBody(JSON.stringify({ locationId: 'loc-1' })),
      client,
    })

    expect(mocks.viewsUpdate).not.toHaveBeenCalled()
    expect(client.chat.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'U12345', text: expect.stringContaining('処理に失敗しました') }),
    )
    consoleError.mockRestore()
  })
})
