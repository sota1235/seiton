import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  type ServiceAccountKeyError,
} from '@seiton/shared/gcp-service-account-key'

/**
 * サービスアカウントキー JSON の検証エラーを、利用者が次に何をすればよいか
 * 分かる文言に変換する。
 *
 * 壊れた鍵を保存できてしまうと、スキャンは成功扱いのまま 0 件で終わり
 * （scanner 側は各 API のエラーを握りつぶす）、原因の切り分けができない。
 * 保存時に弾いた上で、どこが壊れているかまで伝える。
 */
export function serviceAccountKeyErrorMessage(error: ServiceAccountKeyError): string {
  return `${SERVICE_ACCOUNT_KEY_ERROR_MESSAGES[error]}。Google Cloud からダウンロードした JSON ファイルの内容をそのまま貼り付けてください。`
}
