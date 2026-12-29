export const OUTPUT_FORMATS = ['json', 'table', 'ndjson'] as const
export type OutputFormat = (typeof OUTPUT_FORMATS)[number]

/** 表の列。見出しと、行から値を取り出すドット区切りのパス */
export type Column = readonly [header: string, path: string]

export type ListView = {
  /** レスポンスの中で一覧が入っているキー */
  key: string
  columns: readonly Column[]
}

/**
 * API のレスポンスを整形する。json はそのまま、ndjson は一覧を 1 行 1 件、table は主要な列だけを出す。
 * 一覧でないレスポンスは、table では「キー  値」の行にする
 */
export function formatOutput(body: unknown, format: OutputFormat, list?: ListView): string {
  const rows = list ? get(body, list.key) : undefined

  if (format === 'json') return toSafeJson(body, 2)
  if (format === 'ndjson') {
    return Array.isArray(rows) ? rows.map((row) => toSafeJson(row)).join('\n') : toSafeJson(body)
  }
  if (list && Array.isArray(rows)) {
    if (rows.length === 0) return '(no results)'
    return formatTable([
      list.columns.map(([header]) => header),
      ...rows.map((row) => list.columns.map(([, path]) => formatCell(get(row, path)))),
    ])
  }
  return formatTable(flatten(body).map(([key, value]) => [formatCell(key), formatCell(value)]))
}

/** JSON.stringify がエスケープしない制御文字（C1・書字方向の変更など）も \uXXXX にする。JSON としての値は変わらない */
export function toSafeJson(value: unknown, indent?: number): string {
  return JSON.stringify(value, null, indent).replace(/[\u007f-\u009f\u2028\u2029]|\p{Cf}/gu, (char) =>
    // 補助平面の文字はサロゲートペアとして 2 つに分ける
    Array.from({ length: char.length }, (_, i) => `\\u${char.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''),
  )
}

/** 一覧に続きがあるときの案内。json ではレスポンス自体にページ情報があるため、表と ndjson で使う */
export function moreResultsHint(body: unknown): string | null {
  const cursor = get(body, 'nextCursor')
  if (typeof cursor === 'string') return `More results are available. Use --cursor ${formatCell(cursor)}`

  if (get(body, 'hasMore') === true) return 'Not all results are shown. Narrow them down with filters such as --search.'

  const page = Number(get(body, 'pagination.page') ?? get(body, 'page'))
  const lastPage = Number(
    get(body, 'pagination.totalPages') ?? Math.ceil(Number(get(body, 'total')) / Number(get(body, 'perPage'))),
  )
  return page < lastPage ? `Page ${page} of ${lastPage}. Use --page ${page + 1} for more.` : null
}

export function get(value: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      value,
    )
}

function flatten(value: unknown, prefix = ''): [string, unknown][] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [[prefix, value]]
  return Object.entries(value).flatMap(([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key))
}

/**
 * 端末の表示を乗っ取られないよう制御文字を空白に置き換える
 * （名前や用途は他のユーザーが入力した値で、エスケープシーケンスが含まれうる）
 */
function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '-'
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')
}

/** 全角文字を 2 桁と数えた表示幅 */
function displayWidth(text: string): number {
  let width = 0
  for (const char of text) {
    width += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\p{Emoji_Presentation}]/u.test(char) ? 2 : 1
  }
  return width
}

function formatTable(rows: string[][]): string {
  const widths: number[] = []
  for (const row of rows) {
    row.forEach((cell, i) => {
      widths[i] = Math.max(widths[i] ?? 0, displayWidth(cell))
    })
  }
  return rows
    .map((row) =>
      row
        .map((cell, i) => cell + ' '.repeat((widths[i] ?? 0) - displayWidth(cell)))
        .join('  ')
        .trimEnd(),
    )
    .join('\n')
}
