import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  fetchIdToken: vi.fn(),
  impersonatedOptions: vi.fn(),
  resolveGCPSourceAuthClient: vi.fn(),
}))

vi.mock('google-auth-library', () => ({
  // クラスのモックは arrow function ではなく function コンストラクタで書く（CLAUDE.md）
  Impersonated: function Impersonated(this: Record<string, unknown>, options: unknown) {
    mocks.impersonatedOptions(options)
    this['fetchIdToken'] = mocks.fetchIdToken
  },
}))
vi.mock('./gcp-source-auth', () => ({ resolveGCPSourceAuthClient: mocks.resolveGCPSourceAuthClient }))

import { createAnthropicAuth } from './anthropic-auth'

const EMAIL = 'tenant-abc@seiton-agents.iam.gserviceaccount.com'
const KEYLESS = {
  type: 'anthropic',
  authMethod: 'workload_identity',
  serviceAccountEmail: EMAIL,
  anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
  federationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
} as const

const fetchMock = vi.fn()
const logged: unknown[][] = []

function tokenResponse(token: string, expiresIn = 600): Response {
  return Response.json({ access_token: token, token_type: 'Bearer', expires_in: expiresIn })
}

beforeEach(() => {
  vi.clearAllMocks()
  fetchMock.mockReset()
  logged.length = 0
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args))
  vi.spyOn(console, 'warn').mockImplementation((...args) => void logged.push(args))
  mocks.resolveGCPSourceAuthClient.mockResolvedValue('source-client')
  let count = 0
  mocks.fetchIdToken.mockImplementation(async () => `secret-id-token-${++count}`)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('createAnthropicAuth（Admin API Key）', () => {
  it.each([
    [{ type: 'anthropic', authMethod: 'admin_api_key', adminApiKey: 'key' } as const],
    // authMethod のない既存レコード
    [{ type: 'anthropic', adminApiKey: 'key' } as const],
  ])('x-api-key で送り、トークンの交換はしない', async (credential) => {
    expect(await createAnthropicAuth(credential)()).toEqual({ 'x-api-key': 'key' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('createAnthropicAuth（キーレス）', () => {
  it('テナント SA の ID トークンを交換し、Bearer で送る', async () => {
    fetchMock.mockResolvedValue(tokenResponse('short-lived'))

    expect(await createAnthropicAuth(KEYLESS)()).toEqual({
      authorization: 'Bearer short-lived',
      'anthropic-beta': 'oauth-2025-04-20',
    })

    expect(mocks.impersonatedOptions).toHaveBeenCalledWith({ sourceClient: 'source-client', targetPrincipal: EMAIL })
    expect(mocks.fetchIdToken).toHaveBeenCalledWith('https://api.anthropic.com', { includeEmail: true })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('https://api.anthropic.com/v1/oauth/token')
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        'anthropic-beta': 'oauth-2025-04-20,oidc-federation-2026-04-01',
      },
    })
    expect(JSON.parse(init.body)).toEqual({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: 'secret-id-token-1',
      organization_id: KEYLESS.anthropicOrganizationId,
      federation_rule_id: KEYLESS.federationRuleId,
    })
  })

  it('並行して呼んでも 1 回だけ交換し、期限が近づいたら新しい ID トークンで交換し直す', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async (_url, init) => tokenResponse(`for-${JSON.parse(init.body).assertion}`))
    const auth = createAnthropicAuth(KEYLESS)

    const [first, second] = await Promise.all([auth(), auth()])
    expect(first).toEqual(second)
    vi.advanceTimersByTime(539_000)
    await auth()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(2_000)
    expect(await auth()).toMatchObject({ authorization: 'Bearer for-secret-id-token-2' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('失敗した結果は使い回さず、次の呼び出しで交換し直す', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 })).mockResolvedValueOnce(tokenResponse('ok'))
    const auth = createAnthropicAuth(KEYLESS)

    await expect(auth()).rejects.toThrow('時間をおいて')
    expect(await auth()).toMatchObject({ authorization: 'Bearer ok' })
  })

  it.each([
    [400, { error: 'invalid_request' }, ['400 invalid_request', 'Organization ID とルール ID']],
    [
      401,
      { error: { type: 'authentication_error', message: 'secret-id-token-1' } },
      ['401 authentication_error', '認証履歴', 'Organization ID とルール ID', 'ワークスペースが 1 つ'],
    ],
    [503, null, ['503', '時間をおいて']],
    // 種別の欄に送った値が入っていても出さない
    [401, { error: 'Bad token: secret-id-token-1' }, ['401）', '認証履歴']],
  ])('交換が %s で失敗したら、種別だけを添えて案内する', async (status, body, messages) => {
    fetchMock.mockResolvedValue(Response.json(body, { status }))

    const error = await createAnthropicAuth(KEYLESS)().catch((err: unknown) => err as Error)

    expect(error).toBeInstanceOf(Error)
    for (const message of messages) expect((error as Error).message).toContain(message)
    expect((error as Error).message + JSON.stringify(logged)).not.toContain('secret-id-token')
  })

  it('ID トークンを取得できないときは、運用者への連絡を案内し、詳細はログにだけ出す', async () => {
    mocks.fetchIdToken.mockRejectedValue(new Error('iam.serviceAccounts.getOpenIdToken denied'))

    const error = await createAnthropicAuth(KEYLESS)().catch((err: unknown) => err as Error)

    expect((error as Error).message).toContain('運用者に連絡')
    expect((error as Error).message).not.toContain('getOpenIdToken')
    expect(JSON.stringify(logged)).toContain('getOpenIdToken')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [{ access_token: '', expires_in: 600 }],
    // ヘッダーに使えない文字
    [{ access_token: 'secret-access-token\n', expires_in: 600 }],
    [{ access_token: 'secret-access-token' }],
    [{ access_token: 'secret-access-token', expires_in: 'soon' }],
  ])('応答を読み取れないときは、値を出さずに失敗させる', async (body) => {
    fetchMock.mockResolvedValue(Response.json(body))

    const error = await createAnthropicAuth(KEYLESS)().catch((err: unknown) => err as Error)

    expect((error as Error).message).toContain('読み取れませんでした')
    expect((error as Error).message + JSON.stringify(logged)).not.toContain('secret-access-token')
  })

  it.each([
    [{ ...KEYLESS, serviceAccountEmail: 'not-an-email' }, 'メールアドレスが不正'],
    [{ ...KEYLESS, anthropicOrganizationId: 'org' }, 'Organization ID の形式'],
    [{ ...KEYLESS, federationRuleId: 'rule' }, 'ルール ID の形式'],
  ])('保存された値の形式が不正なら、何も送らずに失敗させる', async (credential, message) => {
    await expect(createAnthropicAuth(credential)()).rejects.toThrow(message)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
