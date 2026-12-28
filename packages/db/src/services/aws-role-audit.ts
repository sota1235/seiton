/** 運用者の確認に使う、AWS の接続 1 件分の情報 */
export type AwsConnection = {
  integrationId: string
  organizationId: string
  organizationName: string
  displayName: string
  /** 'disconnected' は切断済み。検出データを残して切断した接続は、取り込んだ行が台帳に残っている */
  status: string
  roleArn: string | null
  /** 監査ログに残っている、ロールの ARN の変更（古い順）。from は変更前の ARN */
  roleArnChanges: { at: Date; from: string | null }[]
  createdAt: Date
  /** 最後にスキャンが完了した日時。失敗したスキャンでは変わらない */
  lastScannedAt: Date | null
  /** 最後に完了したスキャンが始まった日時。スキャン履歴が残っていなければ null */
  lastScanStartedAt: Date | null
  /** この接続のスキャンで取り込み、今も残っている行の数（アーカイブ済みを含む） */
  locations: number
  credentials: number
  /** そのうち、基準の日時より後のスキャンで 1 度も見つかっていない行の数 */
  unconfirmedLocations: number
  unconfirmedCredentials: number
}

/**
 * ExternalId の確認（docs/adr/033-require-aws-external-id.md）を main に入れた日時。
 * これより前の日時を基準にすると、確認のないスキャンまで確認済みとして扱ってしまう
 */
export const EXTERNAL_ID_CHECK_MERGED_AT = new Date('2026-12-28T11:12:11Z')

const ISO_DATE_TIME_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/**
 * 基準の日時（確認を入れたリリースをデプロイした日時）を読み取る。
 * 基準がずれると、確かめていない接続を確認済みとして見落とす。年だけの値や、タイムゾーンのない値は
 * `new Date()` が別の日時として受け付けてしまうため、形を決めて断る
 */
export function parseVerifiedSince(value: string | undefined, now: Date): Date {
  const text = value?.trim() ?? ''
  const since = new Date(text)
  if (!ISO_DATE_TIME_WITH_OFFSET.test(text) || Number.isNaN(since.getTime())) {
    throw new Error(
      'VERIFIED_SINCE に、ExternalId の確認を入れたリリースをデプロイした日時を、タイムゾーンつきで指定してください（例: 2026-12-28T12:00:00Z）',
    )
  }
  if (since < EXTERNAL_ID_CHECK_MERGED_AT) {
    throw new Error(
      `VERIFIED_SINCE が、ExternalId の確認を入れた日時（${EXTERNAL_ID_CHECK_MERGED_AT.toISOString()}）より前です。デプロイした日時を指定してください`,
    )
  }
  if (since > now) {
    throw new Error('VERIFIED_SINCE が未来の日時です。デプロイした日時を指定してください')
  }
  return since
}

/** ロールの ARN に含まれる AWS アカウント ID（12 桁） */
export function awsAccountIdOfRoleArn(roleArn: string | null): string | null {
  return roleArn?.match(/^arn:[^:]*:iam::(\d{12}):role\//)?.[1] ?? null
}

/** 接続が登録したことのある AWS アカウント。今のロールを先頭に、変更前のロールの分を続ける */
function awsAccountIdsOf(connection: AwsConnection): string[] {
  const roleArns = [connection.roleArn, ...connection.roleArnChanges.map(({ from }) => from)]
  return [...new Set(roleArns.map(awsAccountIdOfRoleArn).filter((id) => id !== null))]
}

/**
 * 今のロールが ExternalId を条件にしていると確かめたスキャンが、完了しているか。
 * since より後に完了したスキャンは、条件があると確かめたロールだけを使っている。
 * ロールを変更した後に始まったスキャンが完了していなければ、確かめたのは変更前のロールである
 */
function isCurrentRoleVerified(connection: AwsConnection, since: Date): boolean {
  const { lastScannedAt } = connection
  if (lastScannedAt === null || lastScannedAt < since) return false
  // スキャンは始まるときに接続設定を読む。スキャンの途中で変更したロールは、そのスキャンでは確かめていない
  const scanStartedAt = connection.lastScanStartedAt ?? lastScannedAt
  return connection.roleArnChanges.every(({ at }) => at < scanStartedAt)
}

export type AwsConnectionReviewReason =
  /** 今のロールを確かめたスキャンが完了していない。取り込んだ行は、どれも確かめていない */
  | 'role_unverified'
  /** ロールを変更したことがあり、確かめた後のスキャンで見つかっていない行が残っている */
  | 'rows_from_changed_role'

export type AwsConnectionToReview = AwsConnection & {
  reasons: AwsConnectionReviewReason[]
  /** 登録したことのある AWS アカウント。今のロールを先頭に、変更前のロールの分を続ける */
  awsAccountIds: string[]
  /** 同じ AWS アカウントを登録したことのある、ほかの組織の接続 */
  sameAccountInOtherOrganizations: {
    connection: AwsConnection
    awsAccountIds: string[]
    /** その接続の今のロールが、確認済みか */
    verified: boolean
  }[]
}

/**
 * ExternalId の条件を確かめないまま取り込んだ行が残っているかもしれない接続。
 *
 * since には、確認を入れたリリースをデプロイした日時を渡す。
 * 確かめていないロールから取り込んだ行は、その組織のロールだという裏付けがない。
 * ロールを変更した接続は、今のロールを確かめていても、変更前のロールから取り込んだ行が残りうる
 */
export function findAwsConnectionsToReview(connections: AwsConnection[], since: Date): AwsConnectionToReview[] {
  return connections.flatMap((connection) => {
    const reasons: AwsConnectionReviewReason[] = []
    if (!isCurrentRoleVerified(connection, since)) reasons.push('role_unverified')
    if (
      connection.roleArnChanges.length > 0 &&
      connection.unconfirmedLocations + connection.unconfirmedCredentials > 0
    ) {
      reasons.push('rows_from_changed_role')
    }
    if (reasons.length === 0) return []

    const awsAccountIds = awsAccountIdsOf(connection)
    const sameAccountInOtherOrganizations = connections
      .filter((other) => other.organizationId !== connection.organizationId)
      .map((other) => ({
        connection: other,
        awsAccountIds: awsAccountIdsOf(other).filter((id) => awsAccountIds.includes(id)),
        verified: isCurrentRoleVerified(other, since),
      }))
      .filter((other) => other.awsAccountIds.length > 0)
    return [{ ...connection, reasons, awsAccountIds, sameAccountInOtherOrganizations }]
  })
}
