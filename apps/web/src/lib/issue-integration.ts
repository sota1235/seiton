import type { CredentialPayload } from '@seiton/credentials-db'
import { ISSUE_INTEGRATION_TYPE } from '@seiton/shared'
import { openIssueRepository } from '@seiton/github-issues'
import { ISSUE_REPOSITORY_ERROR_MESSAGE, issueRepositorySchema } from './integration-schemas'

export type IssueIntegrationCheck = { ok: true; repository: string } | { ok: false; error: string }

/**
 * Issue 用の接続を保存する前の検証。接続の作成・認証情報の更新・リポジトリの変更のすべてで通す。
 * GitHub に問い合わせて条件を満たさなければ、GitHubIssuesError を投げる
 */
export async function verifyIssueIntegration(
  credential: CredentialPayload | null | undefined,
  repository: unknown,
): Promise<IssueIntegrationCheck> {
  if (credential?.type !== ISSUE_INTEGRATION_TYPE) {
    return { ok: false, error: 'GitHub App の認証情報を入力してください。' }
  }
  const parsed = issueRepositorySchema.safeParse(repository)
  if (!parsed.success) return { ok: false, error: ISSUE_REPOSITORY_ERROR_MESSAGE }

  const { fullName } = await openIssueRepository(credential, parsed.data)
  return { ok: true, repository: fullName }
}
