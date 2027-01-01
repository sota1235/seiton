'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Inbox, Package, Plug, LogOut, Users, UserRound, Settings, NotebookText, Menu, X, type LucideIcon,
} from 'lucide-react'
import { BrandIcon } from '@/components/icons/brand-icon'
import { Button, IconButton } from '@/components/ui/button'
import { isActiveNavPath } from '@/lib/nav'

/** 黒地の上のボタン。共通のボタンの色は白地用なので、文字・ホバー・フォーカスの枠を上書きする */
const ON_SIDEBAR_CLASS =
  'text-sidebar-foreground/80 hover:bg-sidebar-foreground/[0.16] hover:text-sidebar-foreground focus-visible:outline-sidebar-foreground'

type NavItem = {
  href: string
  /** 選択中とみなすパス。省略すると href と同じ */
  activePath?: string
  label: string
  icon: LucideIcon
}

type NavGroup = {
  /** 見出し。先頭の主機能のグループには付けない */
  label?: string
  items: NavItem[]
}

// 「管理」を「管理者」としない。member も閲覧や API トークンの発行に使い、
// 「管理者」はロール名と Credential などの管理者を指す言葉として使っているため
const navGroups: NavGroup[] = [
  {
    items: [
      { href: '/inbox', label: 'Task', icon: Inbox },
      { href: '/inventory', label: 'Inventory', icon: Package },
      { href: '/notes', label: 'Notes', icon: NotebookText },
    ],
  },
  {
    label: '組織',
    items: [
      { href: '/teams', label: 'Teams', icon: Users },
      { href: '/users', label: 'Users', icon: UserRound },
    ],
  },
  {
    label: '管理',
    items: [
      { href: '/integrations', label: 'Integrations', icon: Plug },
      { href: '/settings/services', activePath: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

export type DashboardShellProps = {
  email: string
  signOutAction: () => Promise<void>
  /** 公開デモか。デモであることを伝え、ログインがないためサインアウトを出さない */
  isDemo?: boolean
  children: React.ReactNode
}

function DemoBanner() {
  return (
    <p className="shrink-0 border-b border-info-border bg-info-subtle px-4 py-2 text-center text-xs text-info">
      デモ環境です。データは架空のもので、変更は保存されません。実際の認証情報は入力しないでください。
    </p>
  )
}

function Brand() {
  return (
    <h1 className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
      <BrandIcon size={32} />
      seiton
    </h1>
  )
}

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const { href, activePath = href, label, icon: Icon } = item
  const active = isActiveNavPath(usePathname(), activePath)

  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sidebar-foreground ${
        active ? 'bg-sidebar-foreground/[0.16] font-bold' : 'hover:bg-sidebar-foreground/[0.16]'
      }`}
    >
      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sidebar-accent' : ''}`} />
      {label}
    </Link>
  )
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const id = useId()

  return (
    <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {navGroups.map(({ label, items }, index) => {
        const labelId = label ? `${id}-${index}` : undefined
        return (
          <div key={label ?? 'main'} role={label ? 'group' : undefined} aria-labelledby={labelId} className="space-y-1">
            {label && (
              <p id={labelId} className="px-3 text-xs text-sidebar-foreground/80">
                {label}
              </p>
            )}
            {items.map((item) => (
              <NavLink key={item.href} item={item} onNavigate={onNavigate} />
            ))}
          </div>
        )
      })}
    </nav>
  )
}

function SignOutButton({ signOutAction }: { signOutAction: () => Promise<void> }) {
  return (
    <form action={signOutAction}>
      <Button
        type="submit"
        variant="ghost"
        icon={<LogOut />}
        className={`w-full justify-start gap-3 px-3 font-normal ${ON_SIDEBAR_CLASS}`}
      >
        サインアウト
      </Button>
    </form>
  )
}

export function DashboardShell({ email, signOutAction, isDemo = false, children }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="flex flex-col md:flex-row h-dvh bg-page">
      {/* モバイル: 上部ヘッダー + ハンバーガーメニュー */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-sidebar text-sidebar-foreground shrink-0">
        <Brand />
        <IconButton
          label="メニューを開く"
          icon={<Menu />}
          onClick={() => setMenuOpen(true)}
          className={`-mr-2 h-9 w-9 [&>svg]:h-5 [&>svg]:w-5 ${ON_SIDEBAR_CLASS}`}
        />
      </header>

      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <button
            aria-label="メニューを閉じる"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-foreground/30 w-full h-full"
          />
          <div className="absolute inset-y-0 right-0 w-64 max-w-[80vw] bg-sidebar text-sidebar-foreground shadow-xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-sidebar-foreground/[0.16]">
              <div className="min-w-0">
                <Brand />
                <p className="mt-1 text-xs text-sidebar-foreground/80 truncate">{email}</p>
              </div>
              <IconButton
                label="メニューを閉じる"
                icon={<X />}
                onClick={() => setMenuOpen(false)}
                className={`-mr-2 h-9 w-9 [&>svg]:h-5 [&>svg]:w-5 ${ON_SIDEBAR_CLASS}`}
              />
            </div>
            <NavLinks onNavigate={() => setMenuOpen(false)} />
            {!isDemo && (
              <div className="px-3 py-4 border-t border-sidebar-foreground/[0.16]">
                <SignOutButton signOutAction={signOutAction} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* デスクトップ: 従来のサイドバー */}
      <aside className="hidden md:flex w-56 flex-col bg-sidebar text-sidebar-foreground shrink-0">
        <div className="px-6 py-5 border-b border-sidebar-foreground/[0.16]">
          <Brand />
          <p className="mt-1.5 text-xs text-sidebar-foreground/80 truncate">{email}</p>
        </div>
        <NavLinks />
        {!isDemo && (
          <div className="px-3 py-4 border-t border-sidebar-foreground/[0.16]">
            <SignOutButton signOutAction={signOutAction} />
          </div>
        )}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {isDemo && <DemoBanner />}
        <main className="flex-1 overflow-auto min-h-0">{children}</main>
      </div>
    </div>
  )
}
