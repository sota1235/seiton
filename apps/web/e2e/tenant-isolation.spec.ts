import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER, MEMBER_STORAGE_STATE_PATH } from './env'
import {
  createCredential,
  createLocation,
  createNote,
  createServiceFixture,
  createTeam,
  seedIntegrationWithScanLogs,
  seedOtherOrganization,
  uniqueName,
} from './helpers'

/**
 * 組織の分離。Route Handler とページには DB を直接引くものがあり、
 * その organization_id の条件が実際に実行されるのは E2E だけなので、ここで守る。
 */
type ApiCall = [method: string, url: string, data?: unknown]

/**
 * ID を受け取る API（パスに [xxxId] を持つもの）を、すべてのメソッドについてファイルから集める。
 * 足した API を下の一覧に書き忘れると、テストが落ちる
 */
const API_DIR = path.resolve(__dirname, '../src/app/api')
const idEndpoints = fs
  .readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
  .filter((file) => path.basename(file) === 'route.ts' && file.includes('['))
  .map((file) => ({ file, route: `/api/${path.dirname(file).split(path.sep).join('/')}` }))
  // 認証の API と、呼び出し元のサービスが組織を渡す Internal API は、ログイン中の人の組織で絞らない
  .filter(({ route }) => !/^\/api\/(auth|internal)\//.test(route))
  .flatMap(({ file, route }) =>
    [...fs.readFileSync(path.join(API_DIR, file), 'utf8').matchAll(/^export const (GET|POST|PUT|PATCH|DELETE)\b/gm)].map(
      (match) => `${match[1]} ${route}`,
    ),
  )
  .sort()

function isCalled(endpoint: string, calls: ApiCall[]) {
  const pattern = new RegExp(`^${endpoint.replace(/\[[^\]]+\]/g, '[^/?]+')}$`)
  return calls.some(([method, url]) => pattern.test(`${method} ${url}`))
}

test.describe('ほかの組織のデータ', () => {
  test('一覧には、自分の組織のものだけが出る', async ({ request }) => {
    const label = uniqueName('iso')
    const other = await seedOtherOrganization(`${label}-other`)
    // 同じ語で検索に一致する行を自分の組織にも作り、絞り込みが空振りしていないことを確かめる
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture, { name: `${label}-own` })
    const location = await createLocation(request, fixture, `${label}-own`)
    const team = await createTeam(request, `${label}-own`)
    const note = await createNote(request, `${label}-own`)

    const lists: { url: string; own?: string; other: string }[] = [
      { url: `/api/inventory/credentials?status=all&search=${label}`, own: credential.id, other: other.credentialId },
      { url: `/api/inventory/locations?status=all&search=${label}`, own: location.id, other: other.locationId },
      { url: `/api/inventory/locations?status=all&linkStatus=unlinked&search=${label}`, own: location.id, other: other.locationId },
      { url: `/api/notes?status=all&q=${label}`, own: note.id, other: other.noteId },
      { url: '/api/teams', own: team.id, other: other.teamId },
      { url: '/api/tasks?type=note_unattached&limit=100', own: credential.id, other: other.credentialId },
      { url: '/api/tasks?type=unlinked&limit=100', own: location.id, other: other.locationId },
      { url: '/api/users', other: other.userId },
      { url: '/api/integrations', other: other.integrationId },
      { url: '/api/note-templates', other: other.templateId },
    ]
    // どこで漏れているかを一度に見られるよう、失敗しても残りを続ける
    for (const list of lists) {
      const res = await request.get(list.url)
      expect.soft(res.status(), list.url).toBe(200)
      const body = await res.text()
      expect.soft(body, list.url).toContain(list.own ?? '[')
      expect.soft(body, list.url).not.toContain(list.other)
      expect.soft(body, list.url).not.toContain(`${label}-other`)
    }
  })

  test('ID を指定しても、読むことも変えることもできない', async ({ request }) => {
    const other = await seedOtherOrganization(uniqueName('iso'))
    const own = await createServiceFixture(request)
    const ownCredential = await createCredential(request, own)
    const ownLocation = await createLocation(request, own, uniqueName('loc'))
    const credential = `/api/inventory/credentials/${other.credentialId}`
    const replacement = {
      inherit: { locations: true, owners: true, purpose: true, sensitivity: true, notes: true },
      planRevoke: true,
    }
    const location = `/api/inventory/${other.locationId}`
    const integration = `/api/integrations/${other.integrationId}`
    const team = `/api/teams/${other.teamId}`
    const note = `/api/notes/${other.noteId}`

    const service = `/api/settings/services/${other.serviceId}`
    const user = { userId: E2E_MEMBER_USER.id }
    const manualLocation = { identifier: 'x', serviceId: own.serviceId, typeId: own.locationTypeId }

    const calls: ApiCall[] = [
      ['GET', credential],
      ['GET', `${credential}/history`],
      ['PATCH', credential, { purpose: 'x' }],
      ['DELETE', credential],
      ['POST', `${credential}/restore`],
      ['POST', `${credential}/planned-action`, { plannedAction: 'revoke' }],
      ['POST', `${credential}/manual-locations`, manualLocation],
      ['POST', `${credential}/admins`, user],
      ['DELETE', `${credential}/admins`, user],
      ['GET', `${credential}/replacement`],
      ['GET', `/api/inventory/credentials/${ownCredential.id}/replacement?successorId=${other.credentialId}`],
      ['POST', `${credential}/replacement`, { ...replacement, successor: { name: 'x' } }],
      ['POST', `/api/inventory/credentials/${ownCredential.id}/replacement`, { ...replacement, successor: { id: other.credentialId } }],
      ['DELETE', `${credential}/replacement`],
      ['POST', `${credential}/links`, { locationId: ownLocation.id }],
      ['POST', `/api/inventory/credentials/${ownCredential.id}/links`, { locationId: other.locationId }],
      ['DELETE', `${credential}/links`, { locationId: other.locationId }],
      ['GET', location],
      ['GET', `${location}/history`],
      ['PATCH', location, { enrichment: { serviceId: own.serviceId, keyTypeId: own.keyTypeId } }],
      ['POST', `${location}/admins`, user],
      ['DELETE', `${location}/admins`, user],
      ['PATCH', `/api/inventory/locations/${other.locationId}`, { note: 'x' }],
      ['DELETE', `/api/inventory/locations/${other.locationId}`],
      ['POST', `/api/inventory/locations/${other.locationId}/restore`],
      ['GET', `/api/leaks/${other.leakId}`],
      ['POST', `/api/leaks/${other.leakId}/dismissal`, { reason: 'test', coveredUntil: new Date().toISOString() }],
      ['DELETE', `/api/leaks/${other.leakId}/dismissal`],
      ['DELETE', `/api/issue-links/${other.issueLinkId}`],
      ['GET', `${integration}/history`],
      ['GET', `${integration}/scan-logs`],
      ['GET', `${integration}/scan-logs/${other.scanLogId}`],
      ['GET', `${integration}/onepassword/sync-targets`],
      ['PATCH', `${integration}/onepassword/sync-targets`, { updates: [{ id: 'x', status: 'approved' }] }],
      ['DELETE', `${integration}/onepassword/sync-targets/x`],
      ['PATCH', integration, { displayName: 'x' }],
      ['POST', `${integration}/scan`],
      ['PUT', `${integration}/credential`, { type: 'github', method: 'private_key', appId: '1', privateKey: 'x', installationId: 1 }],
      ['DELETE', `${integration}/credential`],
      ['PUT', `${integration}/issue-labels`, { labels: [] }],
      ['DELETE', integration],
      ['GET', team],
      ['PATCH', team, { name: 'x' }],
      ['POST', `${team}/members`, user],
      ['DELETE', `${team}/members`, user],
      ['GET', `${team}/slack-channels`],
      ['POST', `${team}/slack-channels`, { channelId: 'C00000000' }],
      ['DELETE', `${team}/slack-channels/C00000000`],
      ['GET', `${team}/slack-channel-options`],
      ['GET', `${team}/issue-labels`],
      ['PUT', `${team}/issue-labels`, { integrationType: 'github_issues', labels: [] }],
      ['DELETE', team],
      ['GET', note],
      ['GET', `${note}/history`],
      ['PATCH', note, { title: 'x' }],
      ['POST', `${note}/credentials`, { credentialIds: [ownCredential.id] }],
      ['DELETE', `${note}/credentials/${other.credentialId}`],
      ['POST', `${note}/admins`, user],
      ['DELETE', `${note}/admins/${other.userId}`],
      ['DELETE', note],
      ['PATCH', `/api/note-templates/${other.templateId}`, { name: 'x' }],
      ['DELETE', `/api/note-templates/${other.templateId}`],
      ['POST', `${service}/key-types`, { name: 'x' }],
      ['DELETE', `${service}/key-types/${other.keyTypeId}`],
      ['POST', `${service}/location-types`, { name: 'x' }],
      ['DELETE', `${service}/location-types/${other.locationTypeId}`],
      ['PATCH', service, { name: 'x' }],
      ['DELETE', service],
      ['DELETE', `/api/settings/api-tokens/${other.apiTokenId}`],
      ['DELETE', `/api/invitations/${other.invitationId}`],
      ['PATCH', `/api/users/${other.userId}`, { role: 'admin' }],
      ['DELETE', `/api/users/${other.userId}`],
    ]
    expect(
      idEndpoints.filter((endpoint) => !isCalled(endpoint, calls)),
      'ID を受け取る API を足したら、ほかの組織の ID で 404 になることを上の一覧で確かめる',
    ).toEqual([])

    for (const [method, url, data] of calls) {
      const res = await request.fetch(url, { method, data })
      expect.soft(res.status(), `${method} ${url}: ${await res.text()}`).toBe(404)
    }
  })

  test('インテグレーションの詳細と、履歴のページは開けない', async ({ page }) => {
    const label = uniqueName('iso')
    const { integrationId } = await seedOtherOrganization(label)

    for (const path of [`/integrations/${integrationId}`, `/integrations/${integrationId}/scan-logs`, `/integrations/${integrationId}/history`]) {
      await page.goto(path)
      await expect(page.getByText('This page could not be found.')).toBeVisible()
      await expect(page.getByText(label)).toBeHidden()
    }
  })
})

test.describe('member', () => {
  test.use({ storageState: MEMBER_STORAGE_STATE_PATH })

  test('スキャン履歴のページは開けず、概要に戻る', async ({ page }) => {
    const displayName = uniqueName('MemberScanLog')
    const { integrationId } = await seedIntegrationWithScanLogs(displayName)

    await page.goto(`/integrations/${integrationId}/scan-logs`)

    await expect(page).toHaveURL(new RegExp(`/integrations/${integrationId}$`))
    await expect(page.getByRole('heading', { name: displayName })).toBeVisible()
    await expect(page.getByRole('link', { name: 'スキャン履歴' })).toBeHidden()
    await expect(page.getByTestId('scan-log-row')).toHaveCount(0)
  })

  test('接続の変更履歴は開けず、導線も出ない', async ({ page, request }) => {
    const displayName = uniqueName('MemberHistory')
    const { integrationId } = await seedIntegrationWithScanLogs(displayName)

    await page.goto(`/integrations/${integrationId}/history`)
    await expect(page).toHaveURL(new RegExp(`/integrations/${integrationId}$`))
    await expect(page.getByRole('heading', { name: displayName })).toBeVisible()
    await expect(page.getByRole('link', { name: '変更履歴' })).toBeHidden()

    await page.goto('/integrations/history')
    await expect(page).toHaveURL(/\/integrations$/)
    await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible()
    await expect(page.getByRole('link', { name: '変更履歴' })).toBeHidden()

    for (const url of ['/api/integrations/history', `/api/integrations/${integrationId}/history`]) {
      expect((await request.get(url)).status(), url).toBe(403)
    }
  })

  test('ノートのテンプレートを変更・削除できない', async ({ request }) => {
    for (const method of ['PATCH', 'DELETE']) {
      const res = await request.fetch('/api/note-templates/any', { method, data: { name: 'x' } })
      expect(res.status(), method).toBe(403)
    }
  })
})
