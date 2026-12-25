import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  appOptions: [] as Array<Record<string, unknown>>,
  receiverOptions: [] as Array<Record<string, unknown>>,
  actions: [] as string[],
  views: [] as string[],
  routes: [] as string[],
}))

vi.mock('@slack/bolt', () => {
  // クラスのモックは通常の function コンストラクタで定義する
  function App(this: Record<string, unknown>, options: Record<string, unknown>) {
    mocks.appOptions.push(options)
    this['action'] = (actionId: string) => mocks.actions.push(actionId)
    this['view'] = (callbackId: string) => mocks.views.push(callbackId)
  }
  function ExpressReceiver(this: Record<string, unknown>, options: Record<string, unknown>) {
    mocks.receiverOptions.push(options)
    this['router'] = { get: (path: string) => mocks.routes.push(path) }
  }
  return { default: { App, ExpressReceiver } }
})

const originalEnv = process.env

describe('createApp', () => {
  beforeEach(() => {
    vi.resetModules()
    for (const list of Object.values(mocks)) list.length = 0
    process.env = {
      ...originalEnv,
      SLACK_BOT_TOKEN: 'xoxb-test-token',
      SLACK_SIGNING_SECRET: 'test-signing-secret',
      INTERNAL_API_SECRET: 'test-internal-api-secret-0123456789abcdef',
    }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('Slack からのリクエストは Signing Secret で署名を検証する（HTTP モード）', async () => {
    const { createApp } = await import('./app')

    createApp()

    expect(mocks.receiverOptions).toEqual([{ signingSecret: 'test-signing-secret' }])
    expect(mocks.appOptions[0]).toMatchObject({ token: 'xoxb-test-token' })
    // Socket Mode は使わない
    expect(mocks.appOptions[0]).not.toHaveProperty('socketMode')
    expect(mocks.appOptions[0]).not.toHaveProperty('appToken')
  })

  it('Slack への通信エラーに元のエラー（リクエストヘッダを含む）を付けさせない', async () => {
    const { createApp } = await import('./app')

    createApp()

    // 既定（true）のままだと、ハンドラがエラーをログに出したときにボットトークンが残る。
    // この設定が実際の SDK でトークンを落とすことは apps/web の slack-client-options.test.ts が確かめる
    expect(mocks.appOptions[0]?.['clientOptions']).toEqual({ attachOriginalToWebAPIRequestError: false })
  })

  it('ハンドラとヘルスチェックを登録する', async () => {
    const { createApp } = await import('./app')

    createApp()

    expect(mocks.actions.sort()).toEqual(['enrichment_not_owner', 'enrichment_open_modal', 'service_select'])
    expect(mocks.views.sort()).toEqual(['enrichment_submit', 'reassign_owner_submit'])
    expect(mocks.routes).toEqual(['/health'])
  })

  it('操作対象の組織の設定を必要としない（web が決める）', async () => {
    delete process.env['DEFAULT_ORGANIZATION_ID']
    const { createApp } = await import('./app')

    expect(() => createApp()).not.toThrow()
  })

  it.each(['SLACK_BOT_TOKEN', 'SLACK_SIGNING_SECRET', 'INTERNAL_API_SECRET'])(
    '%s が未設定なら起動時に失敗する',
    async (key) => {
      delete process.env[key]
      const { createApp } = await import('./app')

      expect(() => createApp()).toThrow(`${key} environment variable is required`)
    },
  )
})
