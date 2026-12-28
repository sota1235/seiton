/**
 * ExternalId の条件を確かめないまま取り込んだ AWS のデータが残っていないかを調べる、運用者向けのスクリプト。
 *
 * 読み取りだけを行い、データは変更しない。実行の手順と結果の読み方は
 * docs/guides/aws-external-id-audit.md を参照。
 *
 * 環境変数:
 * - VERIFIED_SINCE  ExternalId の確認を入れたリリース（docs/adr/033-require-aws-external-id.md）を
 *                   デプロイした日時（必須。例: 2026-12-28T12:00:00Z）
 */
import { findUnverifiedAwsConnections, listAwsConnections } from '@seiton/db'

async function main() {
  const since = new Date(process.env['VERIFIED_SINCE']?.trim() ?? '')
  if (Number.isNaN(since.getTime())) {
    throw new Error(
      'VERIFIED_SINCE に、ExternalId の確認を入れたリリースをデプロイした日時を指定してください（例: 2026-12-28T12:00:00Z）',
    )
  }

  const connections = await listAwsConnections()
  const unverified = findUnverifiedAwsConnections(connections, since)

  console.log(
    `[audit-aws-roles] AWS の接続 ${connections.length} 件のうち、${since.toISOString()} 以降にスキャンが完了していない接続: ${unverified.length} 件`,
  )
  // 1 件を 1 行の JSON で出す（Cloud Logging で 1 件ずつ読めるようにする）
  for (const connection of unverified) {
    console.log(
      JSON.stringify({
        organizationId: connection.organizationId,
        organizationName: connection.organizationName,
        integrationId: connection.integrationId,
        displayName: connection.displayName,
        status: connection.status,
        roleArn: connection.roleArn,
        awsAccountId: connection.awsAccountId,
        createdAt: connection.createdAt.toISOString(),
        lastScannedAt: connection.lastScannedAt?.toISOString() ?? null,
        locations: connection.locations,
        credentials: connection.credentials,
        sameAccountInOtherOrganizations: connection.sameAccountInOtherOrganizations.map((other) => ({
          organizationId: other.organizationId,
          organizationName: other.organizationName,
          integrationId: other.integrationId,
          verified: other.lastScannedAt !== null && other.lastScannedAt >= since,
        })),
      }),
    )
  }
  process.exit(0)
}

main().catch((err) => {
  console.error('[audit-aws-roles] 失敗しました:', err)
  process.exit(1)
})
