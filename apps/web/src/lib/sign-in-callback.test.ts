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
const verifiedProfile = { email_verified: true }

describe('handleSignIn', () => {
  beforeEach(() => {
    vi.clearAllMocks()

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
        profile: { email_verified: false },
      })

      expect(result).toBe(false)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it('email_verified が未定義の場合はサインインを拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'attacker@example.com', name: 'Attacker' },
        account: googleAccount,
        profile: {},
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
        profile: { email_verified: false },
      })

      expect(mocks.insert).not.toHaveBeenCalled()
    })
  })

  describe('provider / email の検証', () => {
    it('google 以外の provider は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: { provider: 'github' },
        profile: verifiedProfile,
      })

      expect(result).toBe(false)
    })

    it('account が null の場合は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: null,
        profile: verifiedProfile,
      })

      expect(result).toBe(false)
    })

    it('email が無い場合は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: null, name: 'User' },
        account: googleAccount,
        profile: verifiedProfile,
      })

      expect(result).toBe(false)
    })

    it('ドメイン部を持たない email は拒否する', async () => {
      const result = await handleSignIn({
        user: { email: 'no-at-sign', name: 'User' },
        account: googleAccount,
        profile: verifiedProfile,
      })

      expect(result).toBe(false)
      expect(mocks.transaction).not.toHaveBeenCalled()
    })
  })

  describe('検証済みアドレスでのサインイン', () => {
    it('既存組織の新規ユーザーは member として作成される', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })
      mocks.usersFindFirst.mockResolvedValue(undefined)

      const result = await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: verifiedProfile,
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
      mocks.organizationsFindFirst.mockResolvedValue(undefined)
      mocks.usersFindFirst.mockResolvedValue(undefined)

      const result = await handleSignIn({
        user: { email: 'founder@new-company.com', name: 'Founder' },
        account: googleAccount,
        profile: verifiedProfile,
      })

      expect(result).toBe(true)
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'admin' }),
      )
    })

    it('新規組織にはデフォルトのメモテンプレートが投入される', async () => {
      mocks.organizationsFindFirst.mockResolvedValue(undefined)
      mocks.usersFindFirst.mockResolvedValue(undefined)

      const result = await handleSignIn({
        user: { email: 'founder@new-company.com', name: 'Founder' },
        account: googleAccount,
        profile: verifiedProfile,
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
      mocks.usersFindFirst.mockResolvedValue(undefined)

      await handleSignIn({
        user: { email: 'user@example.com', name: 'User' },
        account: googleAccount,
        profile: verifiedProfile,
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
        profile: verifiedProfile,
      })

      expect(result).toBe(true)
      expect(mocks.insert).not.toHaveBeenCalled()
    })

    it('name が無い場合は email を表示名に使う', async () => {
      mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1', domain: 'example.com' })
      mocks.usersFindFirst.mockResolvedValue(undefined)

      await handleSignIn({
        user: { email: 'user@example.com', name: null },
        account: googleAccount,
        profile: verifiedProfile,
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
        profile: verifiedProfile,
      })

      expect(result).toBe(false)
    })
  })
})
