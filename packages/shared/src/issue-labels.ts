import type { IssueIntegrationType } from './types'

/**
 * 外部の Issue に付けるラベル（docs/specs/spec-issue-tracker.md §6）。
 * 画面では複数のラベルを区切り文字でつないで 1 つの欄に入力する
 */

/** 保存できるラベルの長さ。作る先ごとの上限は ISSUE_LABEL_MAX_LENGTH で確かめる */
export const ISSUE_LABEL_COLUMN_LENGTH = 255
/** 作る先のサービスが受け付けるラベルの長さ。種別を足すと、ここにも足すまで型エラーになる */
const ISSUE_LABEL_MAX_LENGTH: Record<IssueIntegrationType, number> = {
  github_issues: 50,
}
/** 1 つの設定に書けるラベルの数 */
export const ISSUE_LABELS_MAX = 10

/** 大文字と小文字だけが違うラベルは、先に書かれた方だけを残す（GitHub では同じラベルになる） */
export function uniqueIssueLabels(labels: string[]): string[] {
  const seen = new Set<string>()
  return labels.filter((label) => {
    const key = label.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function parseIssueLabels(text: string): string[] {
  return uniqueIssueLabels(text.split(/[,、]/).map((label) => label.trim()).filter((label) => label !== ''))
}

export function formatIssueLabels(labels: string[]): string {
  return labels.join(', ')
}

/** 保存できない理由。問題がなければ null */
export function issueLabelsError(type: IssueIntegrationType, labels: string[]): string | null {
  if (labels.length > ISSUE_LABELS_MAX) return `ラベルは 1 か所に ${ISSUE_LABELS_MAX} 個まで設定できます`
  const maxLength = ISSUE_LABEL_MAX_LENGTH[type]
  if (labels.some((label) => label.length > maxLength)) {
    return `ラベルは ${maxLength} 文字以内で入力してください`
  }
  // 区切り文字が入っていると、次に画面で保存したときに別々のラベルに分かれる
  if (labels.some((label) => label.trim() !== label || /^$|[,、\p{Cc}]/u.test(label))) {
    return 'ラベルに使えない文字が入っています'
  }
  return null
}
