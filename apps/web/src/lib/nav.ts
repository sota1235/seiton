/**
 * ナビゲーションリンクのアクティブ判定。
 * サイドバー系ナビ（DashboardShell / DocsNav）で共用し、
 * 「現在ページ or その配下ならアクティブ」の定義を一箇所に保つ。
 */
export function isActiveNavPath(pathname: string, href: string): boolean {
  // trailingSlash 設定やリバースプロキシ由来の末尾スラッシュ差異で
  // ハイライトが消えないよう、比較前に正規化する
  const normalize = (path: string) =>
    path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path

  const current = normalize(pathname)
  const target = normalize(href)
  return current === target || current.startsWith(`${target}/`)
}
