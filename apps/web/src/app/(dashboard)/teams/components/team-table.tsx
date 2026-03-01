'use client'

import Link from 'next/link'

export type TeamItem = {
  id: string
  name: string
  description: string | null
  memberCount: number
  createdAt: string
}

export type TeamTableProps = {
  items: TeamItem[]
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function TeamTable({ items }: TeamTableProps) {
  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>チームが見つかりませんでした。</p>
      </div>
    )
  }

  return (
    <div className="border rounded-lg overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-600">チーム名</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">説明</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">メンバー数</th>
            <th className="text-left px-4 py-3 font-medium text-gray-600">作成日</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3">
                <Link
                  href={`/teams/${item.id}`}
                  className="font-medium text-gray-900 hover:text-blue-600 transition-colors"
                >
                  {item.name}
                </Link>
              </td>
              <td className="px-4 py-3 text-gray-600">
                {item.description ?? <span className="text-gray-400">--</span>}
              </td>
              <td className="px-4 py-3 text-gray-600">
                {item.memberCount}
                <span className="text-xs text-gray-400 ml-0.5">人</span>
              </td>
              <td className="px-4 py-3 text-gray-500 text-xs">
                {formatDate(item.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
