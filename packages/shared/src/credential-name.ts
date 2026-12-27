/** identity_credentials.name の上限（DB カラム長と一致させること） */
export const CREDENTIAL_NAME_MAX_LENGTH = 200

/**
 * 自動同期（スキャナ・インテグレーション）で作成する Credential の名前を整形する。
 * 発行元の値（キー名・SA のメール等）は長さや空白の保証がないため、
 * 前後の空白を除いて DB の上限に収め、空なら null（名前なし）にする
 */
export function toCredentialName(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? ''
  if (trimmed === '') return null
  return trimmed.slice(0, CREDENTIAL_NAME_MAX_LENGTH)
}
