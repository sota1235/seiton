import { expect, test } from '@playwright/test'
import { createTeam, seedIntegrationOnly, uniqueName } from './helpers'

/**
 * リクエストボディが JSON として読めないときの応答。
 * 呼び出し側の誤りなので 400 を返す（500 だとサーバー側の障害と区別できず、監視のノイズにもなる）。
 */
test.describe('JSON として読めないリクエストボディ', () => {
  // Playwright は JSON の Content-Type で文字列を渡すと JSON 文字列に直して送るため、
  // 壊れたボディをそのまま送るには Buffer で渡す
  const brokenJson = {
    headers: { 'Content-Type': 'application/json' },
    data: Buffer.from('{"name": '),
  }

  test('不正な JSON は 400 を返す', async ({ request }) => {
    const res = await request.post('/api/teams', brokenJson)

    expect(res.status()).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON' })
  })

  test('空のボディは 400 を返す', async ({ request }) => {
    const res = await request.post('/api/teams', {
      headers: { 'Content-Type': 'application/json' },
      data: Buffer.from(''),
    })

    expect(res.status()).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON' })
  })

  test('インテグレーションの更新も、不正な JSON は 400 を返す', async ({ request }) => {
    const { integrationId } = await seedIntegrationOnly(uniqueName('BrokenJson'))

    const res = await request.patch(`/api/integrations/${integrationId}`, brokenJson)

    expect(res.status()).toBe(400)
  })

  test('不正な JSON を送ったあとも、正しいリクエストは受け付ける', async ({ request }) => {
    await request.post('/api/teams', brokenJson)

    // createTeam は 201 以外で失敗する
    const team = await createTeam(request, uniqueName('AfterBrokenJson'))

    expect(team.id).toBeTruthy()
  })
})
