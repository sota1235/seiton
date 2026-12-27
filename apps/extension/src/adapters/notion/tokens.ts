import type { CredentialCandidate, ExtractionResult, SiteAdapter } from '../types'
import { parseNotionDate } from './date'
import { labelTexts, pageUrlWithoutHash, textNodes } from './dom'

// Notion の個人用アクセストークン一覧（app.notion.com/developers/tokens。2026-12 に実ページで確認）
//   列: 名前 / ワークスペース / 機能 / ステータス / 作成済み / 最終使用日 / 操作
//   行に ID もトークンのマスク表示も出ないため、externalId は「ワークスペース/名前」、
//   identifierHint は null になる。自分のトークンしか表示されないページなので personal を付ける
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
  const countById = new Map<string, number>()
  const credentials: CredentialCandidate[] = []
  const configUrl = pageUrlWithoutHash(doc)

  for (const row of Array.from(table.querySelectorAll('tbody tr'))) {
    const cells = Array.from(row.querySelectorAll('td'))
    // 名前は 1 文字でもよいため、アイコンを除く labelTexts ではなく textNodes で読む
    const nameCell = cells[COLUMN.NAME]
    const displayName = nameCell ? textNodes(nameCell)[0] : undefined
    if (cells.length < MIN_COLUMNS || !displayName) {
      warnings.push('Skipped a row that could not be parsed')
      continue
    }
    const textOf = (index: number) => textNodes(cells[index]!).join(' ')
    const workspace = labelTexts(cells[COLUMN.WORKSPACE]!)[0] ?? ''

    // 同名のトークンを台帳から漏らさないよう、2 件目以降は番号で区別する
    const baseId = `${workspace}/${displayName}`.slice(0, 190)
    const count = (countById.get(baseId) ?? 0) + 1
    countById.set(baseId, count)

    const capabilities = textNodes(cells[COLUMN.CAPABILITIES]!)
    const lastUsedOn = parseNotionDate(textOf(COLUMN.LAST_USED))
    credentials.push({
      externalId: count === 1 ? baseId : `${baseId}#${count}`,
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
  version: 1,
  servicePresetName: 'Notion',
  urlPrefixes: ['https://app.notion.com/developers/tokens', 'https://www.notion.so/developers/tokens'],
  personal: true,
  extract,
}
