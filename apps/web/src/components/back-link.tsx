'use client'

import { useSyncExternalStore } from 'react'
import NextLink from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { lastListQuery } from '@/lib/last-list-query'

const subscribe = () => () => {}

export type BackLinkProps = {
  /** 一覧のパス（例: /notes） */
  path: string
  /** 一覧を経由していないときに使うクエリ */
  fallbackQuery?: string
  children: React.ReactNode
}

/** 直前に見ていた一覧へ、絞り込みを保ったまま戻るリンク */
export function BackLink({ path, fallbackQuery = '', children }: BackLinkProps) {
  const query = useSyncExternalStore(subscribe, () => lastListQuery(path), () => null) ?? fallbackQuery

  return (
    <NextLink
      href={query ? `${path}?${query}` : path}
      className="mb-4 inline-flex items-center gap-1 text-sm text-link underline underline-offset-2 hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {children}
    </NextLink>
  )
}
