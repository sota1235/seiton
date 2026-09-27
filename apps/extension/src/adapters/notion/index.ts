import { sanitizeHint } from '../../lib/sanitize'
import type { CredentialCandidate, ExtractionResult, SiteAdapter } from '../types'

// Notion のインテグレーション一覧ページのアダプタ。
// 旧: https://www.notion.so/my-integrations（カードは /my-integrations/internal/<uuid> へリンク）
// 新: https://app.notion.com/developers/connections（カードは /developers/connections/<id> へリンク）
// リンク末尾の ID を externalId として使う。
// セレクタは表示文言に依存しない構造属性（href）を使う（Notion UI はローカライズされるため）

const INTEGRATION_LINK_PATHS = ['/my-integrations/internal/', '/developers/connections/'] as const
const INTEGRATION_LINK_SELECTOR = INTEGRATION_LINK_PATHS.map((p) => `a[href*="${p}"]`).join(', ')
const INTEGRATION_ID_PATTERN = /\/(?:my-integrations\/internal|developers\/connections)\/([^/?#]+)/

/** 相対 href を絶対 URL にする。ページの Origin が取れなければ Notion の既定ホストで補う */
function resolveConfigUrl(doc: Document, href: string): string {
  const base = doc.location?.origin
  const fallback = base && base !== 'null' && base.startsWith('http') ? base : 'https://www.notion.so'
  return new URL(href, fallback).toString()
}
// シークレットのマスク表示（例: "secret_…3kfa" / "ntn_••••abcd"）だけを拾うための
// パターン。マスク文字を含まない文字列（＝reveal 済みの可能性がある表示）は無視する
const MASKED_SECRET_PATTERN = /(?:secret_|ntn_)[^A-Za-z0-9]*[•·*…]+[^•·*…]{0,8}$/

function extractCardName(card: Element): string | null {
  // カード内の見出し的要素を優先し、なければリンクテキストにフォールバック
  const heading = card.querySelector('h1, h2, h3, h4, [data-testid="integration-name"]')
  const text = (heading?.textContent ?? card.textContent ?? '').trim()
  if (!text) return null
  // カード全文にフォールバックした場合に備え、先頭行だけ使う
  const firstLine = text.split('\n')[0]?.trim() ?? ''
  return firstLine.length > 0 ? firstLine.slice(0, 200) : null
}

const TEXT_NODE = 3

function extractMaskedHint(card: Element): ReturnType<typeof sanitizeHint> {
  // カード内のテキストノードからマスク表示のシークレットを探す。
  // reveal ボタンは操作しない・input の .value も読まない（アダプタ契約）
  const elements = [card, ...Array.from(card.querySelectorAll('*'))]
  for (const element of elements) {
    for (const node of Array.from(element.childNodes)) {
      if (node.nodeType !== TEXT_NODE) continue
      const text = node.textContent?.trim() ?? ''
      if (text.length === 0 || text.length > 100) continue
      if (MASKED_SECRET_PATTERN.test(text)) {
        // マスク以降の末尾数文字のみをヒント化する
        return sanitizeHint(text.replace(/^(?:secret_|ntn_)/, ''))
      }
    }
  }
  return null
}

export const notionAdapter: SiteAdapter = {
  id: 'notion',
  version: 2,
  servicePresetName: 'Notion',
  urlPrefixes: [
    'https://app.notion.com/developers/connections',
    'https://www.notion.so/developers/connections',
    'https://www.notion.so/my-integrations',
    'https://www.notion.so/profile/integrations',
  ],
  extract(doc: Document): ExtractionResult {
    const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>(INTEGRATION_LINK_SELECTOR))

    if (links.length === 0) {
      // ログイン画面へリダイレクトされている場合はログインフォームが存在する
      if (doc.querySelector('input[type="email"], input[type="password"]')) {
        return { ok: false, error: 'NOT_LOGGED_IN', detail: 'Notion login form detected' }
      }
      return {
        ok: false,
        error: 'PARSE_FAILED',
        detail: 'No integration links found — the page layout may have changed',
      }
    }

    const warnings: string[] = []
    const seen = new Set<string>()
    const credentials: CredentialCandidate[] = []

    for (const link of links) {
      const href = link.getAttribute('href') ?? ''
      const idPart = INTEGRATION_ID_PATTERN.exec(href)?.[1] ?? ''
      if (!idPart) {
        warnings.push(`Skipped a card with unparseable href: ${href.slice(0, 80)}`)
        continue
      }
      if (seen.has(idPart)) continue
      seen.add(idPart)

      // カードのルート要素（リンクの近傍）から名前とマスクヒントを拾う。
      // 1枚のカードが壊れていても全体は失敗させない（防御的パース）
      const card = link.closest('li, article, [role="listitem"]') ?? link
      const displayName = extractCardName(card)
      if (!displayName) {
        warnings.push(`Skipped integration ${idPart}: name not found`)
        continue
      }

      credentials.push({
        externalId: idPart,
        displayName,
        keyTypeName: 'Internal Integration Secret',
        identifierHint: extractMaskedHint(card),
        configUrl: resolveConfigUrl(doc, href),
        metadata: {},
      })
    }

    if (credentials.length === 0) {
      return {
        ok: false,
        error: 'PARSE_FAILED',
        detail: `Found ${links.length} integration links but could not parse any card`,
      }
    }

    return { ok: true, credentials, warnings }
  },
}
