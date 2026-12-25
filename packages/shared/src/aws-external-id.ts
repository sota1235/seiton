/**
 * 利用者の IAM ロールを AssumeRole するときに渡す ExternalId。
 *
 * どの組織の依頼かを AWS 側で見分けられるよう、組織ごとに一意な値を使う。
 * 組織 ID は接続前に決まっていて変わらないため、そのまま使える。
 * scanner が渡す値と画面に表示する値がずれないよう、両方ともこの関数で求める。
 *
 * API の入力や integrations.config から受け取らないこと。
 * 利用者が値を選べると、他の組織の値を渡せてしまう。
 */
export function awsExternalIdForOrganization(organizationId: string): string {
  if (!organizationId) throw new Error('organizationId is required to derive the AWS ExternalId')
  return organizationId
}
