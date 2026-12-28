/** 運用者の確認に使う、AWS の接続 1 件分の情報 */
export type AwsConnection = {
  integrationId: string
  organizationId: string
  organizationName: string
  displayName: string
  /** 'disconnected' は切断済み。検出データを残して切断した接続は、取り込んだ行が台帳に残っている */
  status: string
  roleArn: string | null
  createdAt: Date
  /** 最後にスキャンが完了した日時。失敗したスキャンでは変わらない */
  lastScannedAt: Date | null
  /** この接続のスキャンで取り込み、今も残っている行の数（アーカイブ済みを含む） */
  locations: number
  credentials: number
}

/** ロールの ARN に含まれる AWS アカウント ID（12 桁） */
export function awsAccountIdOfRoleArn(roleArn: string | null): string | null {
  return roleArn?.match(/^arn:[^:]*:iam::(\d{12}):role\//)?.[1] ?? null
}

export type UnverifiedAwsConnection = AwsConnection & {
  awsAccountId: string | null
  /** 同じ AWS アカウントを登録している、ほかの組織の接続 */
  sameAccountInOtherOrganizations: AwsConnection[]
}

/**
 * ロールが ExternalId を条件にしていると確かめたスキャンが、1 度も完了していない接続。
 *
 * since には、確認を入れたリリース（docs/adr/033-require-aws-external-id.md）をデプロイした日時を渡す。
 * それ以降に完了したスキャンは、条件があると確かめたロールだけを使っている。
 * 完了していない接続の行は、条件を確かめないまま取り込んだものなので、その組織のロールだという裏付けがない
 */
export function findUnverifiedAwsConnections(connections: AwsConnection[], since: Date): UnverifiedAwsConnection[] {
  return connections
    .filter(({ lastScannedAt }) => lastScannedAt === null || lastScannedAt < since)
    .map((connection) => {
      const awsAccountId = awsAccountIdOfRoleArn(connection.roleArn)
      return {
        ...connection,
        awsAccountId,
        sameAccountInOtherOrganizations: connections.filter(
          (other) =>
            awsAccountId !== null &&
            other.organizationId !== connection.organizationId &&
            awsAccountIdOfRoleArn(other.roleArn) === awsAccountId,
        ),
      }
    })
}
