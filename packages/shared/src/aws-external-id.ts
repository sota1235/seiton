/**
 * AWS の AssumeRole に付ける外部 ID（`sts:ExternalId`）の導出。
 *
 * seiton は全テナントのスキャンを同じ AWS プリンシパルから AssumeRole する。外部 ID が無いと、
 * テナント B が「テナント A の IAM ロール ARN」を自分のインテグレーションに登録するだけで、
 * seiton を経由して A のアカウントを読めてしまう（confused deputy）。
 *
 * 対策として、外部 ID を**組織ごとに固有の値**にし、利用者にはロールの信頼ポリシーで
 * 自組織の外部 ID を必須にしてもらう。こうすると B のスキャンは B の外部 ID でしか
 * AssumeRole できず、A のロールには拒否される。
 *
 * - 値は必ず「インテグレーションを所有する組織」から導出する。クライアントの入力からは
 *   受け取らないこと（入力で差し替えられると対策にならない）
 * - 外部 ID は秘密情報ではない（AWS の位置づけもアカウント ID と同等）。利用者の画面に
 *   表示し、信頼ポリシーに書き写してもらう
 *
 * 同じ値を web（画面への表示）と scanner（AssumeRole）が使うため、ここに集約する。
 * 純粋関数のみでクライアントコンポーネントからも import できる。
 */

const AWS_EXTERNAL_ID_PREFIX = 'seiton-'

/** AWS が外部 ID に許可する文字（英数字と `+=,.@:/-`、アンダースコア）と長さ（2〜1224 文字） */
const AWS_EXTERNAL_ID_REGEX = /^[\w+=,.@:/-]{2,1224}$/

/** 組織の外部 ID を返す。組織 ID が外部 ID に使えない文字を含む場合は例外を投げる */
export function awsExternalIdForOrganization(organizationId: string): string {
  const externalId = `${AWS_EXTERNAL_ID_PREFIX}${organizationId}`
  if (organizationId.length === 0 || !AWS_EXTERNAL_ID_REGEX.test(externalId)) {
    throw new Error('Cannot derive an AWS external ID from this organization ID')
  }
  return externalId
}
