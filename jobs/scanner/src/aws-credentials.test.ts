import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  fromWebTokenMock: vi.fn(),
}))

vi.mock('@aws-sdk/credential-providers', () => ({
  fromWebToken: mocks.fromWebTokenMock,
}))

import { fetchGoogleIdToken, resolveAWSSourceCredentials } from './aws-credentials'

function makeFetch(response: { ok: boolean; status?: number; text?: string }) {
  return vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status ?? (response.ok ? 200 : 500),
    text: () => Promise.resolve(response.text ?? ''),
  }) as unknown as typeof fetch
}

const GCP_ENV = {
  SCANNER_AWS_CREDENTIAL_SOURCE: 'gcp-oidc',
  SCANNER_AWS_RUNTIME_ROLE_ARN: 'arn:aws:iam::123456789012:role/seiton-scanner-runtime',
  SCANNER_AWS_OIDC_AUDIENCE: 'https://seiton.example/aws',
}

describe('fetchGoogleIdToken', () => {
  beforeEach(() => vi.clearAllMocks())

  it('メタデータサーバに audience 付きで Metadata-Flavor ヘッダを送る', async () => {
    const fetchImpl = makeFetch({ ok: true, text: 'header.payload.signature' })

    const token = await fetchGoogleIdToken('https://seiton.example/aws', fetchImpl)

    expect(token).toBe('header.payload.signature')
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] ?? []
    expect(url).toBe(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=https%3A%2F%2Fseiton.example%2Faws',
    )
    expect(init).toMatchObject({ headers: { 'Metadata-Flavor': 'Google' } })
  })

  it('前後の空白を落とす', async () => {
    const fetchImpl = makeFetch({ ok: true, text: '  a.b.c\n' })
    await expect(fetchGoogleIdToken('aud', fetchImpl)).resolves.toBe('a.b.c')
  })

  it('タイムアウト付きのリクエストを送る', async () => {
    const fetchImpl = makeFetch({ ok: true, text: 'a.b.c' })

    await fetchGoogleIdToken('aud', fetchImpl)

    const [, init] = vi.mocked(fetchImpl).mock.calls[0] ?? []
    expect((init as RequestInit | undefined)?.signal).toBeInstanceOf(AbortSignal)
  })

  it('メタデータサーバに到達できない場合は理由を含むエラーにする', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError')) as unknown as typeof fetch

    // 無期限に待ち続けず、原因が分かる形で失敗すること
    await expect(fetchGoogleIdToken('aud', fetchImpl)).rejects.toThrow('Failed to reach the Google Cloud metadata server')
  })

  it('メタデータサーバが 404 を返す場合はエラーにする', async () => {
    const fetchImpl = makeFetch({ ok: false, status: 404 })
    await expect(fetchGoogleIdToken('aud', fetchImpl)).rejects.toThrow('HTTP 404')
  })

  it('空のトークンはエラーにする', async () => {
    const fetchImpl = makeFetch({ ok: true, text: '   ' })
    await expect(fetchGoogleIdToken('aud', fetchImpl)).rejects.toThrow('empty')
  })
})

describe('resolveAWSSourceCredentials', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ['環境変数が未設定', {}],
    ['gcp-oidc 以外の値', { SCANNER_AWS_CREDENTIAL_SOURCE: 'default' }],
  ])('%s の場合は undefined を返す（デフォルト認証チェーンに委ねる）', (_label, env) => {
    expect(resolveAWSSourceCredentials('ap-northeast-1', env)).toBeUndefined()
  })

  it.each([
    ['ロール ARN がない', { ...GCP_ENV, SCANNER_AWS_RUNTIME_ROLE_ARN: '' }],
    ['audience がない', { ...GCP_ENV, SCANNER_AWS_OIDC_AUDIENCE: '' }],
  ])('gcp-oidc で %s 場合はエラーにする', (_label, env) => {
    expect(() => resolveAWSSourceCredentials('ap-northeast-1', env)).toThrow(
      'SCANNER_AWS_RUNTIME_ROLE_ARN and SCANNER_AWS_OIDC_AUDIENCE',
    )
  })

  it('gcp-oidc の場合は provider を返す（この時点ではトークンを取得しない）', () => {
    const provider = resolveAWSSourceCredentials('ap-northeast-1', GCP_ENV)

    expect(provider).toBeTypeOf('function')
    // 遅延評価であること。生成しただけでメタデータサーバを叩かない
    expect(mocks.fromWebTokenMock).not.toHaveBeenCalled()
  })

  it('provider の呼び出しごとに ID トークンを取り直して fromWebToken に渡す', async () => {
    const credentials = { accessKeyId: 'AKIA', secretAccessKey: 'secret' }
    mocks.fromWebTokenMock.mockReturnValue(() => Promise.resolve(credentials))

    const tokens = ['token-1', 'token-2']
    const fetchSpy = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(tokens.shift() ?? '') }),
    )
    vi.stubGlobal('fetch', fetchSpy)

    const provider = resolveAWSSourceCredentials('ap-northeast-1', GCP_ENV)
    await provider?.()
    await provider?.()

    // 失効後の再取得で古いトークンを使い回さないこと
    expect(mocks.fromWebTokenMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ webIdentityToken: 'token-1' }))
    expect(mocks.fromWebTokenMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ webIdentityToken: 'token-2' }))
    expect(mocks.fromWebTokenMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        roleArn: GCP_ENV.SCANNER_AWS_RUNTIME_ROLE_ARN,
        roleSessionName: 'seiton-scanner-runtime',
        clientConfig: { region: 'ap-northeast-1' },
      }),
    )

    vi.unstubAllGlobals()
  })
})
