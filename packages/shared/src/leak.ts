/** 漏洩したキーと台帳の突合に使う共通定義（docs/specs/spec-leak-matching.md） */

/** キーの種類ごとの、公開の識別子の形式。キーの値が ID として入らないよう、CLI と API の両方で検証する */
export const LEAK_IDENTIFIER_PATTERNS = {
  aws_access_key: /^AKIA[A-Z0-9]{16}$/,
  gcp_service_account_key: /^[0-9a-f]{40}$/,
} as const

export type LeakKeyKind = keyof typeof LEAK_IDENTIFIER_PATTERNS
export const LEAK_KEY_KINDS = Object.keys(LEAK_IDENTIFIER_PATTERNS) as [LeakKeyKind, ...LeakKeyKind[]]

/** 検出したツール */
export const LEAK_SOURCES = ['gitleaks'] as const
export type LeakSource = (typeof LEAK_SOURCES)[number]

/** 1 回の取り込みで送れる件数 */
export const LEAK_IMPORT_MAX_FINDINGS = 500
export const LEAK_REPOSITORY_MAX_LENGTH = 200
export const LEAK_PATH_MAX_LENGTH = 2048

/** `owner/repo`。GitLab のサブグループのように 3 階層以上もある。URL や認証情報は受け付けない */
const REPOSITORY_PATTERN = /^(?!\.{1,2}\/)[\w.~-]+(?:\/(?!\.{1,2}(?:\/|$))[\w.~-]+)+$/

export function isLeakRepository(value: string): boolean {
  return value.length <= LEAK_REPOSITORY_MAX_LENGTH && REPOSITORY_PATTERN.test(value)
}

/**
 * 同じリポジトリが別の名前で重複しないように揃える。
 * GitHub や GitLab は大文字と小文字を区別しないため、小文字にする
 */
export function normalizeLeakRepository(value: string): string {
  return value.replace(/\.git$/i, '').toLowerCase()
}

export function isLeakIdentifier(kind: LeakKeyKind, value: string): boolean {
  return LEAK_IDENTIFIER_PATTERNS[kind].test(value)
}

export type LeakFindingInput = {
  kind: LeakKeyKind
  identifier: string
  repository: string
  path: string
  line: number
  commitSha: string
}
