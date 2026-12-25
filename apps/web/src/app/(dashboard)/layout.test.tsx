import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  redirect: vi.fn((path: string): never => {
    // next/navigation の redirect と同じく、呼び出し元の処理をそこで止める
    throw new Error(`REDIRECT:${path}`)
  }),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth, signOut: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@/components/auth/permission-provider', () => ({
  PermissionProvider: ({ role, children }: { role: string; children: ReactNode }) => (
    <div data-role={role}>{children}</div>
  ),
}))
vi.mock('@/components/dashboard-shell', () => ({
  DashboardShell: ({ email, children }: { email: string; children: ReactNode }) => (
    <div data-email={email}>{children}</div>
  ),
}))

import DashboardLayout from './layout'

async function renderLayout(): Promise<string> {
  return renderToStaticMarkup(await DashboardLayout({ children: <p>ページの中身</p> }))
}

describe('DashboardLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('サインイン済みなら、ロールとメールアドレスを渡してページを表示する', async () => {
    mocks.auth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1', role: 'admin', email: 'admin@example.com' },
    })

    const html = await renderLayout()

    expect(html).toContain('ページの中身')
    expect(html).toContain('data-role="admin"')
    expect(html).toContain('data-email="admin@example.com"')
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  it.each([
    ['セッションが無い', null],
    ['ユーザー ID が空', { user: { id: '', organizationId: '', role: 'member' } }],
  ])('%s場合は、ログイン画面へ送る', async (_label, session) => {
    mocks.auth.mockResolvedValue(session)

    await expect(renderLayout()).rejects.toThrow('REDIRECT:/login')
  })

  it('セッションを DB と照らし合わせられなかった場合は、ログイン画面へ送らずに案内を出す', async () => {
    // Cookie は有効なままで、サインインし直しても解決しない
    mocks.auth.mockResolvedValue({
      user: { id: '', organizationId: '', role: 'member', email: 'admin@example.com' },
      error: 'SessionCheckUnavailable',
    })

    const html = await renderLayout()

    expect(mocks.redirect).not.toHaveBeenCalled()
    expect(html).toContain('role="alert"')
    expect(html).toContain('サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。')
    // 確認できていないセッションでは、ページの中身も操作も出さない
    expect(html).not.toContain('ページの中身')
    expect(html).not.toContain('admin@example.com')
  })
})
