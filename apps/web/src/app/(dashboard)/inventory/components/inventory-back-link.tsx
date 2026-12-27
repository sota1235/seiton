'use client'

import { BackLink } from '@/components/back-link'
import type { InventoryTab } from './inventory-tabs'

/** 直前に見ていた一覧（タブと絞り込み）へ戻るリンク。一覧を経由していなければ fallbackTab を開く */
export function InventoryBackLink({ fallbackTab }: { fallbackTab: InventoryTab }) {
  return (
    <BackLink path="/inventory" fallbackQuery={`tab=${fallbackTab}`}>
      Inventory に戻る
    </BackLink>
  )
}
