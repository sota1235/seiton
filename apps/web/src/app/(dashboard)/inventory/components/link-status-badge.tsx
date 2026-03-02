'use client'

import { Link, Unlink } from 'lucide-react'

export type LinkStatusBadgeProps = {
  isLinked: boolean
}

export function LinkStatusBadge({ isLinked }: LinkStatusBadgeProps) {
  if (isLinked) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded border bg-green-50 text-green-700 border-green-200 shrink-0 whitespace-nowrap">
        <Link className="w-3 h-3 shrink-0" />
        紐付け済み
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200 shrink-0 whitespace-nowrap">
      <Unlink className="w-3 h-3 shrink-0" />
      未紐付け
    </span>
  )
}
