import { sanitizeHint } from '../../lib/sanitize'
import type { CredentialCandidate, ExtractionResult, SiteAdapter } from '../types'
import { canonicalDeveloperUrl, createIdNumbering, pageUrlWithoutHash, textNodes, textsWithoutIcon } from './dom'

// Notion のインテグレーション一覧ページのアダプタ。
//
// 現行: https://app.notion.com/developers/connections（2026-09 に実ページで確認）
//   一覧は <table>（列: コネクト / インストール可能なワークスペース / 認証の種類 / オーナー / 作成済み）。
//   行クリックは JS 制御で、DOM には行ごとのリンクも ID も存在しない。マスクされた
//   シークレットも一覧には出ない（詳細ページのみ）。
//   → externalId は「ワークスペース/名前」の合成キー、identifierHint は null になる。
//     名前を変更すると別キー扱い（新規 + 消失）になる点はプレビューで人が判断する
// 旧: https://www.notion.so/my-integrations（カードが /my-integrations/internal/<uuid> へリンク）
//   こちらはリンクベースで抽出する（移行期の後方互換）。externalId が UUID で現行のページと異なるため、
//   source を分ける。分けないと、ページを変えて同期したときに全件が「新規 + 消失」になる
//
// セレクタは表示文言に依存しない構造（table 列順・href）を優先する（Notion UI はローカライズされるため）

export const NOTION_SOURCE = 'notion'
const LINKS_SOURCE = 'notion-links'
const INTEGRATION_LINK_SELECTOR = 'a[href*="/my-integrations/internal/"]'
const INTEGRATION_ID_PATTERN = /\/my-integrations\/internal\/([^/?#]+)/

// 一覧テーブルの列順（ヘッダ文言はロケール依存のため位置で扱う）
const COLUMN = { NAME: 0, WORKSPACE: 1, AUTH_TYPE: 2, OWNER: 3 } as const
const MIN_COLUMNS = 3

export const KEY_TYPE_INTERNAL = 'Internal Integration Secret'
const KEY_TYPE_OAUTH = 'OAuth Access Token'

// シークレットのマスク表示（例: "secret_…3kfa" / "ntn_••••abcd"）だけを拾うための
// パターン。マスク文字を含まない文字列（＝reveal 済みの可能性がある表示）は無視する
const MASKED_SECRET_PATTERN = /(?:secret_|ntn_)[^A-Za-z0-9]*[•·*…]+[^•·*…]{0,8}$/

/** 「認証の種類」列の表示からキータイプ名を決める（OAuth 系以外は Internal 扱い） */
function keyTypeNameFor(authTypeText: string): string {
  return /oauth|public|パブリック|公開/i.test(authTypeText) ? KEY_TYPE_OAUTH : KEY_TYPE_INTERNAL
}

/** 相対 href を絶対 URL にする。ページの Origin が取れなければ Notion の既定ホストで補う */
function pageOrigin(doc: Document): string {
  const origin = doc.location?.origin
  return origin && origin !== 'null' && origin.startsWith('http') ? origin : 'https://www.notion.so'
}

/** 一覧にも詳細ページにも出る情報から作る ID。両方のページで同じ値になるようにする */
export function connectionExternalId(workspace: string, name: string): string {
  return `${workspace}/${name}`.slice(0, 190)
}

function extractMaskedHint(card: Element): ReturnType<typeof sanitizeHint> {
  // カード内のテキストノードからマスク表示のシークレットを探す。
  // reveal ボタンは操作しない・input の .value も読まない（アダプタ契約）
  for (const text of textNodes(card)) {
    if (text.length > 100) continue
    if (MASKED_SECRET_PATTERN.test(text)) {
      return sanitizeHint(text.replace(/^(?:secret_|ntn_)/, ''))
    }
  }
  return null
}

/** 現行の一覧テーブル（app.notion.com/developers/connections）から抽出する */
function extractFromTable(doc: Document): ExtractionResult | null {
  const table = Array.from(doc.querySelectorAll('table')).find(
    (t) => t.querySelectorAll('thead th').length >= MIN_COLUMNS && t.querySelector('tbody tr'),
  )
  if (!table) return null

  const warnings: string[] = []
  const numbered = createIdNumbering()
  const credentials: CredentialCandidate[] = []
  const pageUrl = pageUrlWithoutHash(doc)
  const configUrl = pageUrl && canonicalDeveloperUrl(pageUrl)

  for (const row of Array.from(table.querySelectorAll('tbody tr'))) {
    const cells = Array.from(row.querySelectorAll('td'))
    if (cells.length < MIN_COLUMNS) {
      warnings.push(`Skipped a row with ${cells.length} cells`)
      continue
    }

    const [displayName, ...capabilityTexts] = textsWithoutIcon(cells[COLUMN.NAME]!)
    if (!displayName) {
      warnings.push('Skipped a row without a name')
      continue
    }
    const workspace = textsWithoutIcon(cells[COLUMN.WORKSPACE]!)[0] ?? ''
    const authType = textNodes(cells[COLUMN.AUTH_TYPE]!).join(' ')
    const ownerCell = cells[COLUMN.OWNER]
    const owner = ownerCell ? textsWithoutIcon(ownerCell)[0] ?? '' : ''

    // DOM に ID がないため、ワークスペースと名前の組で区別する。作成日は「3日前」のように表示が変わるため使えない
    const externalId = numbered(connectionExternalId(workspace, displayName))

    credentials.push({
      externalId,
      displayName: displayName.slice(0, 200),
      keyTypeName: keyTypeNameFor(authType),
      identifierHint: extractMaskedHint(row),
      configUrl,
      // 例:「コンテンツを読み取る、更新、挿入、ユーザー情報を読み取る」。動詞が省略された文のため分割しない
      ...(capabilityTexts.length > 0 ? { capabilities: capabilityTexts } : {}),
      metadata: { workspace, authType, owner },
    })
  }

  if (credentials.length === 0) {
    return {
      ok: false,
      error: 'PARSE_FAILED',
      detail: 'Found the connections table but could not parse any row',
    }
  }
  return { ok: true, credentials, warnings }
}

/** 旧 My integrations ページ（カードがリンク）から抽出する */
function extractFromLinks(doc: Document): ExtractionResult | null {
  const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>(INTEGRATION_LINK_SELECTOR))
  if (links.length === 0) return null

  const warnings: string[] = []
  const seen = new Set<string>()
  const credentials: CredentialCandidate[] = []
  const origin = pageOrigin(doc)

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
    const heading = card.querySelector('h1, h2, h3, h4')
    const displayName = (heading?.textContent ?? textNodes(card)[0] ?? '').trim().slice(0, 200)
    if (!displayName) {
      warnings.push(`Skipped integration ${idPart}: name not found`)
      continue
    }

    credentials.push({
      externalId: idPart,
      displayName,
      keyTypeName: KEY_TYPE_INTERNAL,
      identifierHint: extractMaskedHint(card),
      configUrl: new URL(href, origin).toString(),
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
  return { ok: true, credentials, warnings, source: LINKS_SOURCE }
}

export const notionAdapter: SiteAdapter = {
  id: NOTION_SOURCE,
  version: 6,
  servicePresetName: 'Notion',
  listPages: [
    'https://app.notion.com/developers/connections',
    'https://www.notion.so/developers/connections',
    'https://www.notion.so/my-integrations',
    'https://www.notion.so/profile/integrations',
  ],
  extract(doc: Document): ExtractionResult {
    const result = extractFromTable(doc) ?? extractFromLinks(doc)
    if (result) return result

    // ログイン画面へリダイレクトされている場合はログインフォームが存在する
    if (doc.querySelector('input[type="email"], input[type="password"]')) {
      return { ok: false, error: 'NOT_LOGGED_IN', detail: 'Notion login form detected' }
    }
    return {
      ok: false,
      error: 'PARSE_FAILED',
      detail: 'No connections table or integration links found — the page layout may have changed',
    }
  },
}
