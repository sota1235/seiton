'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { lastInventoryQuery } from '../inventory-view'
import type { InventoryTab } from './inventory-tabs'

const subscribe = () => () => {}

/** 直前に見ていた一覧（タブと絞り込み）へ戻るリンク。一覧を経由していなければ fallbackTab を開く */
export function InventoryBackLink({ fallbackTab }: { fallbackTab: InventoryTab }) {
  const lastQuery = useSyncExternalStore(subscribe, lastInventoryQuery, () => null)

  return (
    <Link
      href={`/inventory?${lastQuery ?? `tab=${fallbackTab}`}`}
      className="mb-4 inline-flex items-center gap-1 text-sm text-link hover:underline"
    >
      <ArrowLeft className="w-4 h-4" />
      Inventory に戻る
    </Link>
  )
}
