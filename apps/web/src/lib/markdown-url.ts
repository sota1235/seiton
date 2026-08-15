/**
 * ノートのメモ（Markdown）に書かれたリンク URL の検証。
 *
 * Markdown 本文はユーザー入力であり、`[表示テキスト](javascript:...)` のように
 * リンク先へスクリプトを仕込む XSS が成立しうる。描画前にここでスキームを
 * allowlist 判定し、許可されない URL はリンクにしない（プレーンテキストへ落とす）。
 */

/** リンクとして描画を許可するスキーム */
const ALLOWED_PROTOCOLS = ['http:', 'https:', 'mailto:']

/**
 * ブラウザが URL のスキーム判定時に無視する文字（ASCII 制御文字・空白）。
 * `java\nscript:alert(1)` のような難読化を潰すため、判定前に取り除く。
 */
const IGNORED_CHARS = /[\u0000-\u0020\u007f]/g

/**
 * Markdown 由来の URL を検証する。
 *
 * @returns 安全な場合は正規化した URL 文字列、危険・不正な場合は null
 */
export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const url = rawUrl.replace(IGNORED_CHARS, '')
  if (url === '') return null

  // プロトコル相対 URL（//example.com）は見た目が内部リンクなのに外部へ飛ぶため拒否する
  if (url.startsWith('//')) return null

  // 同一オリジンのルート相対リンク（/notes/xxx 等）は許可する
  if (url.startsWith('/')) return url

  // 同一ページ内のフラグメント（#user-content-fn-1 等）は許可する。
  // 脚注の参照リンク・戻りリンクがこの形式で生成される
  if (url.startsWith('#')) return url

  let parsed: URL
  try {
    // 相対 URL（./foo・#anchor 等）はここで例外になり拒否される
    parsed = new URL(url)
  } catch {
    return null
  }

  if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return null

  return url
}

/**
 * `sanitizeMarkdownUrl` を通した URL が外部サイト向きかどうか。
 * 外部リンクには target="_blank" と rel="noopener noreferrer" を付ける。
 */
export function isExternalMarkdownUrl(url: string): boolean {
  return !url.startsWith('/') && !url.startsWith('#')
}
