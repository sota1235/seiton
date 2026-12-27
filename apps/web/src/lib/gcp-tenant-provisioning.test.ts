import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  getAccessToken: vi.fn(),
  findTenantServiceAccount: vi.fn(),
  recordTenantServiceAccount: vi.fn(),
  markTenantServiceAccountDisabled: vi.fn(),
  hasOtherTenantServiceAccountIntegrations: vi.fn(),
}))

vi.mock('google-auth-library', () => ({
  // クラスのモックは arrow function ではなく function コンストラクタで書く（CLAUDE.md）
  GoogleAuth: function GoogleAuth(this: Record<string, unknown>) {
    this['getAccessToken'] = mocks.getAccessToken
  },
}))

vi.mock('@seiton/db', () => ({
  findTenantServiceAccount: mocks.findTenantServiceAccount,
  recordTenantServiceAccount: mocks.recordTenantServiceAccount,
  markTenantServiceAccountDisabled: mocks.markTenantServiceAccountDisabled,
  hasOtherTenantServiceAccountIntegrations: mocks.hasOtherTenantServiceAccountIntegrations,
}))

const ORG_ID = 'p0jyio79i0qly0mx28lepbwv'
const AGENTS_PROJECT = 'seiton-agents-staging'
const EMAIL = `tenant-p0jyio79i0qly0mx28lepbw@${AGENTS_PROJECT}.iam.gserviceaccount.com`

const ACTIVE_ROW = {
  id: 'sa-1',
  organizationId: ORG_ID,
  agentsProjectId: AGENTS_PROJECT,
  accountId: 'tenant-p0jyio79i0qly0mx28lepbw',
  email: EMAIL,
  uniqueId: '101308040572104320377',
  status: 'active',
  disabledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
}

let fetchMock: ReturnType<typeof vi.fn>

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

async function importModule() {
  const mod = await import('./gcp-tenant-provisioning')
  mod.resetGCPAuthForTest()
  return mod
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  process.env['GCP_AGENTS_PROJECT_ID'] = AGENTS_PROJECT
  mocks.getAccessToken.mockResolvedValue('access-token')
  mocks.recordTenantServiceAccount.mockResolvedValue(ACTIVE_ROW)
  fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, {}))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env['GCP_AGENTS_PROJECT_ID']
})

describe('isKeylessGCPEnabled', () => {
  it('GCP_AGENTS_PROJECT_ID があれば true', async () => {
    const { isKeylessGCPEnabled } = await importModule()
    expect(isKeylessGCPEnabled()).toBe(true)
  })

  it('未設定なら false（キー方式のみを出す環境）', async () => {
    delete process.env['GCP_AGENTS_PROJECT_ID']
    const { isKeylessGCPEnabled } = await importModule()
    expect(isKeylessGCPEnabled()).toBe(false)
  })

  it('空白のみの設定は未設定として扱う', async () => {
    process.env['GCP_AGENTS_PROJECT_ID'] = '   '
    const { isKeylessGCPEnabled } = await importModule()
    expect(isKeylessGCPEnabled()).toBe(false)
  })
})

describe('provisionTenantServiceAccount', () => {
  it('台帳に有効な SA があれば作成せず enable だけ呼んで再利用する（GCP 側の無効化ズレを自己修復）', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(ACTIVE_ROW)
    const { provisionTenantServiceAccount } = await importModule()

    const result = await provisionTenantServiceAccount(ORG_ID)

    expect(result).toEqual(ACTIVE_ROW)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toContain(':enable')
    expect(mocks.recordTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('未発行なら SA を作成し、組織 ID から導出したメールで台帳に記録する（新規作成後の enable は省略）', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)
    fetchMock.mockResolvedValue(jsonResponse(200, { email: EMAIL, uniqueId: '101308040572104320377' }))
    const { provisionTenantServiceAccount } = await importModule()

    await provisionTenantServiceAccount(ORG_ID)

    const createCall = fetchMock.mock.calls[0]
    expect(createCall?.[0]).toBe(
      `https://iam.googleapis.com/v1/projects/${AGENTS_PROJECT}/serviceAccounts`,
    )
    expect(JSON.parse(createCall?.[1].body as string)).toMatchObject({
      accountId: 'tenant-p0jyio79i0qly0mx28lepbw',
    })
    // 201 で作成された SA は定義上有効なので enable は呼ばない
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(mocks.recordTenantServiceAccount).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      agentsProjectId: AGENTS_PROJECT,
      accountId: 'tenant-p0jyio79i0qly0mx28lepbw',
      email: EMAIL,
      uniqueId: '101308040572104320377',
    })
  })

  it('SA が既に存在（409）しても取り込んで成功させる', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)
    fetchMock
      .mockResolvedValueOnce(jsonResponse(409, { error: { status: 'ALREADY_EXISTS' } }))
      .mockResolvedValueOnce(jsonResponse(200, {}))
    const { provisionTenantServiceAccount } = await importModule()

    const result = await provisionTenantServiceAccount(ORG_ID)

    expect(result).toEqual(ACTIVE_ROW)
    expect(mocks.recordTenantServiceAccount).toHaveBeenCalled()
  })

  it('一意の ID がない有効な行は、IAM API から取得して埋める', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ ...ACTIVE_ROW, uniqueId: null })
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, {}))
      .mockResolvedValueOnce(jsonResponse(200, { uniqueId: '101308040572104320377' }))
    const { provisionTenantServiceAccount } = await importModule()

    await provisionTenantServiceAccount(ORG_ID)

    expect(fetchMock.mock.calls[1]?.[0]).toMatch(new RegExp(`/serviceAccounts/${encodeURIComponent(EMAIL)}$`))
    expect(fetchMock.mock.calls[1]?.[1].method).toBe('GET')
    expect(mocks.recordTenantServiceAccount).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL, uniqueId: '101308040572104320377' }),
    )
  })

  it('一意の ID を取得できなくても発行は成功させる（Google Cloud の接続には要らないため）', async () => {
    const row = { ...ACTIVE_ROW, uniqueId: null }
    mocks.findTenantServiceAccount.mockResolvedValue(row)
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, {}))
      .mockRejectedValueOnce(new Error('network down'))
    const { provisionTenantServiceAccount } = await importModule()

    expect(await provisionTenantServiceAccount(ORG_ID)).toEqual(row)
    expect(mocks.recordTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('無効化済みの SA は enable してから台帳を active に戻す（再接続の経路）', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({ ...ACTIVE_ROW, status: 'disabled' })
    fetchMock
      .mockResolvedValueOnce(jsonResponse(409, { error: { status: 'ALREADY_EXISTS' } }))
      .mockResolvedValueOnce(jsonResponse(200, {}))
    const { provisionTenantServiceAccount } = await importModule()

    await provisionTenantServiceAccount(ORG_ID)

    expect(fetchMock.mock.calls[1]?.[0]).toContain(':enable')
    expect(mocks.recordTenantServiceAccount).toHaveBeenCalled()
  })

  it('GCP_AGENTS_PROJECT_ID が未設定なら NOT_CONFIGURED', async () => {
    delete process.env['GCP_AGENTS_PROJECT_ID']
    const { provisionTenantServiceAccount, TenantProvisioningError } = await importModule()

    await expect(provisionTenantServiceAccount(ORG_ID)).rejects.toThrow(TenantProvisioningError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('account_id を導出できない組織 ID は INVALID_ORGANIZATION_ID', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)
    const { provisionTenantServiceAccount } = await importModule()

    await expect(provisionTenantServiceAccount('org-with-hyphen')).rejects.toMatchObject({
      code: 'INVALID_ORGANIZATION_ID',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('IAM API の失敗は PROVISIONING_FAILED にし、GCP のエラー本文を利用者に返さない', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)
    fetchMock.mockResolvedValue(
      jsonResponse(403, { error: { message: 'Permission denied on project secret-internal' } }),
    )
    const { provisionTenantServiceAccount } = await importModule()

    await expect(provisionTenantServiceAccount(ORG_ID)).rejects.toMatchObject({
      code: 'PROVISIONING_FAILED',
      message: 'テナント用サービスアカウントの作成に失敗しました',
    })
    expect(mocks.recordTenantServiceAccount).not.toHaveBeenCalled()
  })

  it('エラー応答が JSON でなくてもクラッシュしない', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON')
      },
    })
    const { provisionTenantServiceAccount } = await importModule()

    await expect(provisionTenantServiceAccount(ORG_ID)).rejects.toMatchObject({
      code: 'PROVISIONING_FAILED',
    })
  })

  it('エージェントプロジェクトが変わった場合は新しいプロジェクトで払い出す', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({
      ...ACTIVE_ROW,
      agentsProjectId: 'seiton-agents-old',
    })
    const { provisionTenantServiceAccount } = await importModule()

    await provisionTenantServiceAccount(ORG_ID)

    expect(fetchMock.mock.calls[0]?.[0]).toContain(`/projects/${AGENTS_PROJECT}/serviceAccounts`)
  })
})

describe('disableTenantServiceAccount', () => {
  it('SA を無効化して台帳に反映する', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(ACTIVE_ROW)
    const { disableTenantServiceAccount } = await importModule()

    expect(await disableTenantServiceAccount(ORG_ID)).toBe(true)
    expect(fetchMock.mock.calls[0]?.[0]).toContain(':disable')
    expect(mocks.markTenantServiceAccountDisabled).toHaveBeenCalledWith(ORG_ID)
  })

  it('無効化は SA が作られたプロジェクトに対して行う（台帳の値を使う）', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue({
      ...ACTIVE_ROW,
      agentsProjectId: 'seiton-agents-old',
    })
    const { disableTenantServiceAccount } = await importModule()

    await disableTenantServiceAccount(ORG_ID)

    expect(fetchMock.mock.calls[0]?.[0]).toContain('/projects/seiton-agents-old/serviceAccounts')
  })

  it('未発行・無効化済みなら何もしない', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(null)
    const { disableTenantServiceAccount } = await importModule()

    expect(await disableTenantServiceAccount(ORG_ID)).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('IAM API が失敗しても例外にせず false を返す（切断自体は成功させる）', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(ACTIVE_ROW)
    fetchMock.mockResolvedValue(jsonResponse(403, { error: {} }))
    const { disableTenantServiceAccount } = await importModule()

    expect(await disableTenantServiceAccount(ORG_ID)).toBe(false)
    expect(mocks.markTenantServiceAccountDisabled).not.toHaveBeenCalled()
  })

  it('fetch 自体が落ちても例外にせず false を返す', async () => {
    mocks.findTenantServiceAccount.mockResolvedValue(ACTIVE_ROW)
    fetchMock.mockRejectedValue(new Error('network down'))
    const { disableTenantServiceAccount } = await importModule()

    expect(await disableTenantServiceAccount(ORG_ID)).toBe(false)
  })
})

describe('disableTenantServiceAccountIfUnused', () => {
  beforeEach(() => {
    mocks.findTenantServiceAccount.mockResolvedValue(ACTIVE_ROW)
  })

  it('ほかに使う接続がなければ無効化する', async () => {
    mocks.hasOtherTenantServiceAccountIntegrations.mockResolvedValue(false)
    const { disableTenantServiceAccountIfUnused } = await importModule()

    await disableTenantServiceAccountIfUnused(ORG_ID, 'int-1')

    expect(mocks.hasOtherTenantServiceAccountIntegrations).toHaveBeenCalledWith(ORG_ID, 'int-1')
    expect(mocks.markTenantServiceAccountDisabled).toHaveBeenCalledWith(ORG_ID)
  })

  it('ほかに使う接続が残っていれば無効化しない', async () => {
    mocks.hasOtherTenantServiceAccountIntegrations.mockResolvedValue(true)
    const { disableTenantServiceAccountIfUnused } = await importModule()

    await disableTenantServiceAccountIfUnused(ORG_ID, 'int-1')

    expect(fetchMock).not.toHaveBeenCalled()
    expect(mocks.markTenantServiceAccountDisabled).not.toHaveBeenCalled()
  })

  it('失敗しても例外にしない（切断などの本体は済んでいるため）', async () => {
    mocks.hasOtherTenantServiceAccountIntegrations.mockRejectedValue(new Error('db down'))
    const { disableTenantServiceAccountIfUnused } = await importModule()

    await expect(disableTenantServiceAccountIfUnused(ORG_ID, 'int-1')).resolves.toBeUndefined()
  })
})
