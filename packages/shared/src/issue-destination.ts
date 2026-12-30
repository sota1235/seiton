import type { IssueIntegrationType } from './types'

/** Issue を作る先。GitHub Issues ではリポジトリ、Jira ではプロジェクトにあたる */
export type IssueDestination = { name: string; url: string }

/** 接続の設定から Issue を作る先を読み取る。種別を足すと、ここにも足すまで型エラーになる */
const DESTINATION_READERS: Record<IssueIntegrationType, (config: Record<string, unknown>) => IssueDestination | null> = {
  github_issues: ({ issueRepository }) =>
    typeof issueRepository === 'string' && issueRepository !== ''
      ? { name: issueRepository, url: `https://github.com/${issueRepository}` }
      : null,
}

/** まだ決まっていなければ null */
export function issueDestinationOf(type: IssueIntegrationType, config: unknown): IssueDestination | null {
  return config !== null && typeof config === 'object'
    ? DESTINATION_READERS[type](config as Record<string, unknown>)
    : null
}
