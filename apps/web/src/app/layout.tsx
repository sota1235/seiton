import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'seiton',
  description: 'Non-Human Identity ライフサイクル管理プラットフォーム',
  // 社内向けツールのため検索エンジンにインデックスさせない（子ページにも継承される）
  robots: { index: false, follow: false },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  )
}
