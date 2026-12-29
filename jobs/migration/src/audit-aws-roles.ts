/**
 * ExternalId の条件を確かめないまま取り込んだ AWS のデータが残っていないかを調べる、運用者向けのスクリプト。
 *
 * 読み取りだけを行い、データは変更しない。実行の手順と結果の読み方は
 * docs/guides/aws-external-id-audit.md を参照。
 *
 * 環境変数:
 * - VERIFIED_SINCE  ExternalId の確認を入れたリリース（docs/adr/033-require-aws-external-id.md）を
 *                   デプロイした日時。タイムゾーンつきで指定する（必須。例: 2026-12-28T12:00:00Z）
 */
import { findAwsConnectionsToReview, listAwsConnections, parseVerifiedSince } from '@seiton/db'

async function main() {
  const since = parseVerifiedSince(process.env['VERIFIED_SINCE'], new Date())
  const connections = await listAwsConnections(since)
  const toReview = findAwsConnectionsToReview(connections, since)

  const lines = [
    `[audit-aws-roles] 基準の日時: ${since.toISOString()} / AWS の接続: ${connections.length} 件 / 確認が必要な接続: ${toReview.length} 件`,
    // 1 件を 1 行の JSON で出す（Cloud Logging で 1 件ずつ読めるようにする）
    ...toReview.map((connection) =>
      JSON.stringify({
        reasons: connection.reasons,
        organizationId: connection.organizationId,
        organizationName: connection.organizationName,
        integrationId: connection.integrationId,
        displayName: connection.displayName,
        status: connection.status,
        roleArn: connection.roleArn,
        awsAccountIds: connection.awsAccountIds,
        roleArnChanges: connection.roleArnChanges.map(({ at, from }) => ({ at: at.toISOString(), from })),
        createdAt: connection.createdAt.toISOString(),
        lastScannedAt: connection.lastScannedAt?.toISOString() ?? null,
        lastScanStartedAt: connection.lastScanStartedAt?.toISOString() ?? null,
        locations: connection.locations,
        unconfirmedLocations: connection.unconfirmedLocations,
        credentials: connection.credentials,
        unconfirmedCredentials: connection.unconfirmedCredentials,
        sameAccountInOtherOrganizations: connection.sameAccountInOtherOrganizations.map((other) => ({
          organizationId: other.connection.organizationId,
          organizationName: other.connection.organizationName,
          integrationId: other.connection.integrationId,
          awsAccountIds: other.awsAccountIds,
          verified: other.verified,
        })),
      }),
    ),
    // 途中で切れた出力を見分けられるよう、最後の行を決めておく
    `[audit-aws-roles] 以上 ${toReview.length} 件`,
  ]
  // 出力先がパイプのとき、書き終える前に終了すると後ろの行が失われる。書き終えてから終了する
  process.stdout.write(`${lines.join('\n')}\n`, () => process.exit(0))
}

main().catch((err) => {
  console.error('[audit-aws-roles] 失敗しました:', err)
  process.exit(1)
})
