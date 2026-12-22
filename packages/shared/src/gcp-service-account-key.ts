import { PRIVATE_KEY_MAX_LENGTH, normalizePrivateKeyPem, type PrivateKeyPemError } from './private-key-pem'

// NOTE: このモジュールは node:crypto に依存するため、クライアントからも import される
// バレル（index.ts）には含めず、`@seiton/shared/gcp-service-account-key` として
// サーバーサイドからのみ import すること。

/**
 * 受け付けるサービスアカウントキー JSON の最大文字数。
 * 実際の JSON は 2.5KB 程度だが、鍵が literal な `\n` でエスケープされている場合も
 * 見込んで PEM の上限に余裕を足した値にしている。
 */
export const SERVICE_ACCOUNT_KEY_JSON_MAX_LENGTH = PRIVATE_KEY_MAX_LENGTH + 4096

/** normalizeServiceAccountKeyJson が失敗した理由 */
export type ServiceAccountKeyError =
  | 'too_long'
  | 'invalid_json'
  | 'not_service_account'
  | 'unsupported_universe'
  | 'missing_client_email'
  | 'missing_private_key'
  | 'not_rsa_key'
  | `private_key_${PrivateKeyPemError}`

export type ServiceAccountKeyResult =
  | {
      ok: true
      /** 正規化済みキーの JSON 文字列（保存用） */
      json: string
      /** 正規化済みキーのオブジェクト（SDK にそのまま渡す用。json を再パースしないこと） */
      credentials: Record<string, unknown>
      clientEmail: string
      privateKeyId: string | null
    }
  | { ok: false; error: ServiceAccountKeyError }

/** UI・ログに出す日本語メッセージ。値そのものは含めない */
export const SERVICE_ACCOUNT_KEY_ERROR_MESSAGES: Record<ServiceAccountKeyError, string> = {
  too_long: 'サービスアカウントキー JSON が長すぎます。ダウンロードした JSON ファイルの内容だけを貼り付けてください',
  invalid_json: 'サービスアカウントキー JSON をパースできません。ダウンロードした JSON ファイルの内容をそのまま貼り付けてください',
  not_service_account:
    'サービスアカウントキーの JSON ではありません（type が service_account である必要があります）',
  unsupported_universe: 'googleapis.com 以外の universe_domain を使うキーには対応していません',
  missing_client_email: 'サービスアカウントキー JSON に client_email がありません',
  missing_private_key: 'サービスアカウントキー JSON に private_key がありません',
  not_rsa_key: 'private_key が RSA 鍵ではありません',
  private_key_too_long: 'private_key が長すぎます',
  private_key_missing_begin_marker: 'private_key に "-----BEGIN ... -----" がありません。JSON をダウンロードしたまま貼り付けてください',
  private_key_missing_end_marker: 'private_key に "-----END ... -----" がありません。途中で切れている可能性があります',
  private_key_invalid_body: 'private_key の本文が壊れています。JSON をダウンロードしたまま貼り付けてください',
  private_key_unparsable: 'private_key をパースできません。鍵が壊れているか、パスフレーズ付きの鍵の可能性があります',
}

/** 対応する universe（通常の Google Cloud）。キー JSON に無い場合も同じ扱いになる */
const DEFAULT_UNIVERSE_DOMAIN = 'googleapis.com'

/** 必須項目のほかに引き継ぐ項目 */
const OPTIONAL_KEY_FIELDS = ['project_id', 'private_key_id', 'client_id'] as const

function pickOptionalStringFields(parsed: Record<string, unknown>): Record<string, string> {
  const picked: Record<string, string> = {}
  for (const field of OPTIONAL_KEY_FIELDS) {
    const value = parsed[field]
    if (typeof value === 'string') picked[field] = value
  }
  return picked
}

/**
 * Google Cloud のサービスアカウントキー JSON を検証し、正規化した JSON を返す。
 *
 * `private_key` はコピー & ペーストで壊れやすく（literal な `\n` のまま貼られる、
 * 改行が失われる等）、壊れた鍵をそのまま保存するとスキャン時に
 * `error:1E08010C:DECODER routines::unsupported` で全 API 呼び出しが失敗する。
 * スキャナーは各 API のエラーを握りつぶして空配列を返すため、
 * 「スキャンは成功したが 0 件」という切り分け困難な状態になる。
 * そのため保存前にここでパースまで検証し、修復した鍵に差し替えて保存する。
 */
export function normalizeServiceAccountKeyJson(json: string): ServiceAccountKeyResult {
  if (json.length > SERVICE_ACCOUNT_KEY_JSON_MAX_LENGTH) return { ok: false, error: 'too_long' }

  let parsed: Record<string, unknown>
  try {
    const value = JSON.parse(json) as unknown
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { ok: false, error: 'invalid_json' }
    }
    parsed = value as Record<string, unknown>
  } catch {
    return { ok: false, error: 'invalid_json' }
  }

  // google-auth-library は type に応じて使うクライアントを変え、external_account では
  // JSON に書かれた任意のファイル・URL を読みに行く。入力値にそれを選ばせない
  if (parsed['type'] !== 'service_account') {
    return { ok: false, error: 'not_service_account' }
  }

  // universe_domain は API の接続先を変えるため、既定以外は受け付けない
  const universeDomain = parsed['universe_domain']
  if (universeDomain !== undefined && universeDomain !== DEFAULT_UNIVERSE_DOMAIN) {
    return { ok: false, error: 'unsupported_universe' }
  }

  const clientEmail = parsed['client_email']
  if (typeof clientEmail !== 'string' || !clientEmail) {
    return { ok: false, error: 'missing_client_email' }
  }

  const privateKey = parsed['private_key']
  if (typeof privateKey !== 'string' || !privateKey) {
    return { ok: false, error: 'missing_private_key' }
  }

  const result = normalizePrivateKeyPem(privateKey)
  if (!result.ok) {
    return { ok: false, error: `private_key_${result.error}` }
  }
  // Google Cloud のサービスアカウントキーは RSA 2048bit
  if (result.keyObject.asymmetricKeyType !== 'rsa') {
    return { ok: false, error: 'not_rsa_key' }
  }

  const privateKeyId = parsed['private_key_id']
  const credentials = {
    ...pickOptionalStringFields(parsed),
    type: 'service_account',
    client_email: clientEmail,
    private_key: result.pem,
  }

  return {
    ok: true,
    json: JSON.stringify(credentials),
    credentials,
    clientEmail,
    privateKeyId: typeof privateKeyId === 'string' && privateKeyId ? privateKeyId : null,
  }
}
