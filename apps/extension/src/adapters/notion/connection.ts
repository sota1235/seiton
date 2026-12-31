import { containsSecretValue } from '@seiton/shared'
import type { ExtractionResult, SiteAdapter } from '../types'
import { canonicalDeveloperUrl, textNodes } from './dom'
import { connectionExternalId, KEY_TYPE_INTERNAL, NOTION_SOURCE } from './index'

// Notion のコネクトの詳細ページ（app.notion.com/developers/connections/<ID>。2026-12 に実ページで確認）
//   一覧の行にはリンクも ID も出ないため、設定ページの URL はここでしか分からない。
//   名前（h1）とワークスペースから一覧と同じ externalId を作り、同期済みのキーの URL を更新する。
//   権限は一覧と文言が違い、交互に同期するたびに差分になるため読まない
//
// API トークンも表示されるページなので、文言ではなく位置で確かめた欄だけを読む。
// 1 つ目のラベルはコネクト名（入力欄）、2 つ目はワークスペース（アイコンと名前）

const NODE_FOLLOWING = 4

/** ページの ID と、ワークスペースを選ぶ spaceId だけを残す */
function detailUrl(doc: Document): string {
  const { origin, pathname, searchParams } = new URL(doc.location.href)
  const url = new URL(pathname.replace(/\/+$/, ''), origin)
  const spaceId = searchParams.get('spaceId')
  if (spaceId) url.searchParams.set('spaceId', spaceId)
  return canonicalDeveloperUrl(url.toString())
}

/**
 * ワークスペースの欄（アイコンのボタン、名前の順）から名前を読む。
 * API トークンの欄（値、ボタンの順）と取り違えないよう、順序まで一致しなければ null を返す
 */
function readWorkspace(field: Element | null | undefined): string | null {
  const button = field?.querySelector('[role="button"]')
  if (!field || !button) return null
  const names = Array.from(field.querySelectorAll('*')).filter(
    (el) => !button.contains(el) && el.childElementCount === 0 && el.textContent?.trim() && !el.closest('svg'),
  )
  const [name] = names
  if (!name || names.length > 1 || textNodes(field).length > 2) return null
  if (!(button.compareDocumentPosition(name) & NODE_FOLLOWING)) return null
  const text = name.textContent!.trim()
  return containsSecretValue(text) || /[•·*…]{3}/.test(text) ? null : text
}

function extract(doc: Document): ExtractionResult {
  const heading = doc.querySelector('h1')
  // 一覧も名前の最初のテキストを使う。違うと別のキーになる
  const displayName = heading ? textNodes(heading)[0] : undefined
  const [nameField, workspaceField] = Array.from(doc.querySelectorAll('label')).map((label) => label.nextElementSibling)
  if (!displayName || !nameField?.querySelector('input')) {
    if (doc.querySelector('input[type="email"], input[type="password"]')) {
      return { ok: false, error: 'NOT_LOGGED_IN', detail: 'Notion login form detected' }
    }
    return {
      ok: false,
      error: 'PARSE_FAILED',
      detail: 'Connection name field not found',
      hint: 'コネクトの詳細ページでは、「設定」タブを開いてからスキャンしてください。',
    }
  }
  const workspace = readWorkspace(workspaceField)
  if (!workspace) {
    return {
      ok: false,
      error: 'PARSE_FAILED',
      detail: 'Workspace field not found',
      hint: 'ワークスペースを読み取れないため、このコネクトの詳細ページには対応していません。',
    }
  }

  return {
    ok: true,
    source: NOTION_SOURCE,
    warnings: [],
    credentials: [
      {
        externalId: connectionExternalId(workspace, displayName),
        displayName: displayName.slice(0, 200),
        // 新しく登録しないため、種類は使われない
        keyTypeName: KEY_TYPE_INTERNAL,
        identifierHint: null,
        configUrl: detailUrl(doc),
        metadata: { workspace },
      },
    ],
  }
}

export const notionConnectionAdapter: SiteAdapter = {
  id: 'notion-connection',
  version: 1,
  servicePresetName: 'Notion',
  listPages: [],
  detailPages: ['https://app.notion.com/developers/connections', 'https://www.notion.so/developers/connections'],
  extract,
}
