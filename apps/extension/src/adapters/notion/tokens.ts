import type { CredentialCandidate, ExtractionResult, SiteAdapter } from '../types'
import { parseNotionDate } from './date'
import { createIdNumbering, pageUrlWithoutHash, textNodes, textsWithoutIcon } from './dom'

// Notion の個人用アクセストークン一覧（app.notion.com/developers/tokens。2026-12 に実ページで確認）
//   列: 名前 / ワークスペース / 機能 / ステータス / 作成済み / 最終使用日 / 操作
//   行に ID もトークンのマスク表示も出ないため、externalId は「ワークスペース/名前@作成日」、
//   identifierHint は null になる。作成日を含めるのは、入れ替え中に並ぶ同名のトークンを取り違えないため。
//   自分のトークンしか表示されないページなので personal を付ける
const COLUMN = { NAME: 0, WORKSPACE: 1, CAPABILITIES: 2, STATUS: 3, CREATED: 4, LAST_USED: 5 } as const
const MIN_COLUMNS = 6

function extract(doc: Document): ExtractionResult {
  const table = Array.from(doc.querySelectorAll('table')).find(
    (t) => t.querySelectorAll('thead th').length >= MIN_COLUMNS && t.querySelector('tbody tr'),
  )
  if (!table) {
    if (doc.querySelector('input[type="email"], input[type="password"]')) {
      return { ok: false, error: 'NOT_LOGGED_IN', detail: 'Notion login form detected' }
    }
    return { ok: false, error: 'PARSE_FAILED', detail: 'No personal access tokens table found' }
  }

  const warnings: string[] = []
  const numbered = createIdNumbering()
  const credentials: CredentialCandidate[] = []
  const configUrl = pageUrlWithoutHash(doc)

  for (const row of Array.from(table.querySelectorAll('tbody tr'))) {
    const cells = Array.from(row.querySelectorAll('td'))
    // この列にはアイコンがない
    const nameCell = cells[COLUMN.NAME]
    const displayName = nameCell ? textNodes(nameCell)[0] : undefined
    if (cells.length < MIN_COLUMNS || !displayName) {
      warnings.push('Skipped a row that could not be parsed')
      continue
    }
    const textOf = (index: number) => textNodes(cells[index]!).join(' ')
    const workspace = textsWithoutIcon(cells[COLUMN.WORKSPACE]!)[0] ?? ''

    const createdOn = parseNotionDate(textOf(COLUMN.CREATED))
    const baseId = `${workspace}/${displayName}`.slice(0, 180) + (createdOn ? `@${createdOn}` : '')

    const capabilities = textNodes(cells[COLUMN.CAPABILITIES]!)
    const lastUsedOn = parseNotionDate(textOf(COLUMN.LAST_USED))
    credentials.push({
      externalId: numbered(baseId),
      displayName: displayName.slice(0, 200),
      keyTypeName: 'Personal Access Token',
      identifierHint: null,
      configUrl,
      ...(capabilities.length > 0 ? { capabilities } : {}),
      ...(lastUsedOn ? { lastUsedOn } : {}),
      metadata: { workspace, status: textOf(COLUMN.STATUS), created: textOf(COLUMN.CREATED) },
    })
  }

  if (credentials.length === 0) {
    return { ok: false, error: 'PARSE_FAILED', detail: 'Found the tokens table but could not parse any row' }
  }
  return { ok: true, credentials, warnings }
}

export const notionTokensAdapter: SiteAdapter = {
  id: 'notion-pat',
  version: 2,
  servicePresetName: 'Notion',
  listPages: ['https://app.notion.com/developers/tokens', 'https://www.notion.so/developers/tokens'],
  personal: true,
  extract,
}
