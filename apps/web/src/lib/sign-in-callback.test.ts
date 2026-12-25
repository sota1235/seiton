import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  organizationsFindFirst: vi.fn(),
  usersFindFirst: vi.fn(),
  insert: vi.fn(),
  insertValues: vi.fn(),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

vi.mock('@seiton/db', () => ({
  db: { transaction: mocks.transaction },
  organizations: { domain: 'organizations.domain' },
  users: { email: 'users.email' },
  noteTemplates: { organizationId: 'noteTemplates.organizationId' },
}))

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((column: unknown, value: unknown) => ({ op: 'eq', column, value })),
}))

vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import { handleSignIn } from './sign-in-callback'

const googleAccount = { provider: 'google' }
/** Google Workspace の組織（example.com）で管理されているアカウントの ID トークン */
const workspaceProfile = { email_verified: true, hd: 'example.com' }
/** 個人の Google アカウントの ID トークン（hd クレームが無い） */
const personalProfile = { email_verified: true }

const WORKSPACE_ACCOUNT_REQUIRED = '/login?error=WorkspaceAccountRequired'

/** organizations.domain で引いたときの検索条件（eq のモックが返す形） */
const organizationByDomain = (domain: string) => ({
  where: { op: 'eq', column: 'organizations.domain', value: domain },
})

describe('handleSignIn', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mocks.organizationsFindFirst.mockResolvedValue(undefined)
    mocks.usersFindFirst.mockResolvedValue(undefined)

    mocks.insertValues.mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'org-1', domain: 'example.com' }]),
    })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })

    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        query: {
          organizations: { findFirst: mocks.organizationsFindFirst },
          users: { findFirst: mocks.usersFindFirst },
        },
        insert: mocks.insert,
      }),
    )
  })

  describe('email_verified の検証', () => {
    it('email_verified が false の場合はサインインを拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'attacker@example.com', name: 'Attacker' },
        account: googleAccount,
        profile: { email_verified: false, hd: 'example.com' },
      })

      expect(result).toBe(false)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it('email_verified が未定義の場合はサインインを拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'attacker@example.com', name: 'Attacker' },
        account: googleAccount,
        profile: { hd: 'example.com' },
      })

      expect(result).toBe(false)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it('profile 自体が無い場合はサインインを拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'attacker@example.com', name: 'Attacker' },
        account: googleAccount,
      })

      expect(result).toBe(false)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it('未検証のアドレスでは組織もユーザーも作成されない', async () => {
      await handleSignIn({
        user: { email: 'attacker@existing-org.com', name: 'Attacker' },
        account: googleAccount,
        profile: { email_verified: false, hd: 'existing-org.com' },
      })

      expect(mocks.insert).not.toHaveBeenCalled()
    })
  })

  describe('provider / email の検証', () => {
    it('google 以外の provider は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: { provider: 'github' },
        profile: workspaceProfile,
      })

      expect(result).toBe(false)
    })

    it('account が null の場合は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: null,
        profile: workspaceProfile,
      })

      expect(result).toBe(false)
    })

    it('email が無い場合は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: null, name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(false)
    })

    it('ドメイン部を持たない email は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'no-at-sign', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(false)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })
  })

  describe('Google Workspace の組織（hd）の検証', () => {
    it('個人の Google アカウント（hd なし）はログイン画面へ戻し、理由を伝える', async () => {
      const result = await handleSignIn({
        user: { email: 'someone@gmail.com', name: 'Someone' },
        account: googleAccount,
        profile: personalProfile,
      })

      expect(result).toBe(WORKSPACE_ACCOUNT_REQUIRED)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it('gmail.com の利用者同士を同じ組織に入れない', async () => {
      // 以前の判定（メールアドレスのドメイン）で作られた gmail.com の組織が残っていても、参加させない
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-gmail', domain: 'gmail.com' })

      const result = await handleSignIn({
        user: { email: 'stranger@gmail.com', name: 'Stranger' },
        account: googleAccount,
        profile: personalProfile,
      })

      expect(result).toBe(WORKSPACE_ACCOUNT_REQUIRED)
      expect(mocks.insert).not.toHaveBeenCalled()
    })

    it('会社のアドレスで作った個人アカウントでは、その会社の組織に入れない', async () => {
      // example.com のアドレスを持っていても、Workspace の管理下に無いアカウントは別物として扱う
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })

      const result = await handleSignIn({
        user: { email: 'former-employee@example.com', name: 'Former Employee' },
        account: googleAccount,
        profile: personalProfile,
      })

      expect(result).toBe(WORKSPACE_ACCOUNT_REQUIRED)
      expect(mocks.insert).not.toHaveBeenCalled()
    })

    it('登録済みの利用者でも、個人アカウントではサインインできない', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-gmail', domain: 'gmail.com' })
      mocks.usersFindFirst.mockResolvedValue({ id: 'user-1', email: 'someone@gmail.com' })

      const result = await handleSignIn({
        user: { email: 'someone@gmail.com', name: 'Someone' },
        account: googleAccount,
        profile: personalProfile,
      })

      expect(result).toBe(WORKSPACE_ACCOUNT_REQUIRED)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it.each([
      ['空文字', ''],
      ['空白のみ', '   '],
      ['数値', 123],
      ['null', null],
      ['配列', ['example.com']],
      ['オブジェクト', { domain: 'example.com' }],
    ])('hd が%sの場合は Workspace アカウントとして扱わない', async (_label, hd) => {
      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        // ID トークンのクレームは実行時には任意の値になりうるため、型を外して渡す
        profile: { email_verified: true, hd } as unknown as { email_verified: boolean; hd: string },
      })

      expect(result).toBe(WORKSPACE_ACCOUNT_REQUIRED)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it('organizations.domain の上限を超える hd は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: { email_verified: true, hd: `${'a'.repeat(250)}.com` },
      })

      expect(result).toBe(WORKSPACE_ACCOUNT_REQUIRED)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })
  })

  describe('所属する組織の判定', () => {
    it('組織はメールアドレスのドメインではなく hd で引く', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })

      const result = await handleSignIn({
        user: { email: 'user@sub.example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(true)
      expect(mocks.organizationsFindFirst).toHaveBeenCalledWith(organizationByDomain('example.com'))
      expect(mocks.organizationsFindFirst).not.toHaveBeenCalledWith(
        organizationByDomain('sub.example.com'),
      )
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org-1', email: 'user@sub.example.com' }),
      )
    })

    it('hd は前後の空白を除き、小文字にそろえて照合する', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })

      await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: { email_verified: true, hd: ' Example.COM ' },
      })

      expect(mocks.organizationsFindFirst).toHaveBeenCalledWith(organizationByDomain('example.com'))
    })

    it('新規組織は hd をドメインと名前にして作成する', async () => {
      await handleSignIn({
        user: { email: 'founder@mail.new-company.com', name: 'Founder' },
        account: googleAccount,
        profile: { email_verified: true, hd: 'new-company.com' },
      })

      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'new-company.com', domain: 'new-company.com' }),
      )
    })

    it('組織名の上限より長い hd でも組織を作成できる（名前は切り詰める）', async () => {
      const hd = `${'a'.repeat(120)}.example.com`

      const result = await handleSignIn({
        user: { email: `founder@${hd}`, name: 'Founder' },
        account: googleAccount,
        profile: { email_verified: true, hd },
      })

      expect(result).toBe(true)
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ name: hd.slice(0, 100), domain: hd }),
      )
    })
  })

  describe('Workspace アカウントでのサインイン', () => {
    it('既存組織の新規ユーザーは member として作成される', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })

      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(true)
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-1',
          email: 'user@example.com',
          role: 'member',
        }),
      )
    })

    it('新規組織の最初のユーザーは admin として作成される', async () => {
      const result = await handleSignIn({
        user: { email: 'founder@new-company.com', name: 'Founder' },
        account: googleAccount,
        profile: { email_verified: true, hd: 'new-company.com' },
      })

      expect(result).toBe(true)
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'admin' }),
      )
    })

    it('新規組織にはデフォルトのメモテンプレートが投入される', async () => {
      const result = await handleSignIn({
        user: { email: 'founder@new-company.com', name: 'Founder' },
        account: googleAccount,
        profile: { email_verified: true, hd: 'new-company.com' },
      })

      expect(result).toBe(true)
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-1',
          name: '標準テンプレート',
        }),
      )
    })

    it('既存組織のサインインではテンプレートを投入しない', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })

      await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(mocks.insertValues).not.toHaveBeenCalledWith(
        expect.objectContaining({ name: '標準テンプレート' }),
      )
    })

    it('既存ユーザーは再作成されない', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })
      mocks.usersFindFirst.mockResolvedValue({ id: 'user-1', email: 'user@example.com' })

      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(true)
      expect(mocks.insert).not.toHaveBeenCalled()
    })

    it('無効化されたユーザーは、Google の認証を通っていてもサインインできない', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })
      mocks.usersFindFirst.mockResolvedValue({
        id: 'user-1',
        email: 'user@example.com',
        deactivatedAt: new Date('2026-01-01T00:00:00Z'),
      })

      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      // 理由が分かるよう、ログイン画面へエラーコード付きで戻す
      expect(result).toBe('/login?error=AccountDeactivated')
      // 新しいユーザーとして登録し直されない
      expect(mocks.insert).not.toHaveBeenCalled()
    })

    it('無効化されていない登録済みのユーザー（deactivatedAt が null）はサインインできる', async () => {
      mocks.usersFindFirst.mockResolvedValue({ id: 'user-1', email: 'user@example.com', deactivatedAt: null })

      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(true)
    })

    it('登録済みの利用者のサインインでは、管理者のいない組織を作らない', async () => {
      // 以前の判定で sub.example.com の組織に入った利用者。hd（example.com）の組織はまだ無い。
      // ここで組織だけ作ると、次に来た example.com の最初の利用者が admin になれない
      mocks.usersFindFirst.mockResolvedValue({
        id: 'user-1',
        email: 'user@sub.example.com',
        organizationId: 'org-sub',
      })

      const result = await handleSignIn({
        user: { email: 'user@sub.example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(true)
      expect(mocks.insert).not.toHaveBeenCalled()
    })

    it('name が無い場合は email を表示名に使う', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })

      await handleSignIn({
        user: { email: 'user@example.com', name: null },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'user@example.com' }),
      )
    })

    it('トランザクションが失敗した場合は false を返す', async () => {
      mocks.transaction.mockRejectedValue(new Error('db down'))

      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: workspaceProfile,
      })

      expect(result).toBe(false)
    })
  })
})
