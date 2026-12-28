import { expect, test } from '@playwright/test'
import { MEMBER_STORAGE_STATE_PATH } from './env'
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
      { url: `/api/notes?status=all&q=${label}`, own: note.id, other: other.noteId },
      { url: '/api/teams', own: team.id, other: other.teamId },
      { url: '/api/tasks?type=all', own: credential.id, other: other.credentialId },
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
    const credential = `/api/inventory/credentials/${other.credentialId}`
    const location = `/api/inventory/${other.locationId}`
    const integration = `/api/integrations/${other.integrationId}`
    const team = `/api/teams/${other.teamId}`
    const note = `/api/notes/${other.noteId}`

    const calls: [method: string, url: string, data?: unknown][] = [
      ['GET', credential],
      ['GET', `${credential}/history`],
      ['PATCH', credential, { purpose: 'x' }],
      ['DELETE', credential],
      ['POST', `${credential}/planned-action`, { plannedAction: 'revoke' }],
      ['POST', `/api/inventory/credentials/${ownCredential.id}/links`, { locationId: other.locationId }],
      ['GET', location],
      ['GET', `${location}/history`],
      ['PATCH', location, { enrichment: { serviceId: own.serviceId, keyTypeId: own.keyTypeId } }],
      ['PATCH', `/api/inventory/locations/${other.locationId}`, { note: 'x' }],
      ['DELETE', `/api/inventory/locations/${other.locationId}`],
      ['GET', `${integration}/scan-logs`],
      ['PATCH', integration, { displayName: 'x' }],
      ['POST', `${integration}/scan`],
      ['PUT', `${integration}/credential`, { type: 'github', method: 'private_key', appId: '1', privateKey: 'x', installationId: 1 }],
      ['DELETE', `${integration}/credential`],
      ['GET', team],
      ['PATCH', team, { name: 'x' }],
      ['DELETE', team],
      ['GET', note],
      ['GET', `${note}/history`],
      ['PATCH', note, { title: 'x' }],
      ['DELETE', note],
      ['PATCH', `/api/note-templates/${other.templateId}`, { name: 'x' }],
      ['DELETE', `/api/note-templates/${other.templateId}`],
      ['DELETE', `/api/settings/services/${other.serviceId}/key-types/${other.keyTypeId}`],
    ]
    for (const [method, url, data] of calls) {
      const res = await request.fetch(url, { method, data })
      expect.soft(res.status(), `${method} ${url}: ${await res.text()}`).toBe(404)
    }
  })

  test('インテグレーションの詳細とスキャン履歴のページは開けない', async ({ page }) => {
    const label = uniqueName('iso')
    const { integrationId } = await seedOtherOrganization(label)

    for (const path of [`/integrations/${integrationId}`, `/integrations/${integrationId}/scan-logs`]) {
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

  test('ノートのテンプレートを変更・削除できない', async ({ request }) => {
    for (const method of ['PATCH', 'DELETE']) {
      const res = await request.fetch('/api/note-templates/any', { method, data: { name: 'x' } })
      expect(res.status(), method).toBe(403)
    }
  })
})
