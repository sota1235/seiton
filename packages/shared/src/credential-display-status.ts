// Credential の表示ステータス導出（spec-inventory-lifecycle.md §4）。
// 保存値（台帳 status / 発行元 issuer_* / 人間の planned_action）から画面表示用の
// ステータスを毎回導出する。中間状態（waiting_for_* 等）を DB に保存しないための要。

export type CredentialDisplayStatusKey =
  | 'archived'
  | 'issuer_dead'
  | 'issuer_missing'
  | 'planned_revoke'
  | 'active'

export type CredentialDisplayStatusInput = {
  status: string
  issuerStatus: string | null
  issuerMissingSince: Date | string | null
  plannedAction: string | null
}

export type CredentialDisplayStatus = {
  key: CredentialDisplayStatusKey
  label: string
  /** 主表示以外に該当した状態（バッジとして併記する） */
  badges: { key: CredentialDisplayStatusKey; label: string }[]
}

const LABELS: Record<CredentialDisplayStatusKey, string> = {
  archived: 'アーカイブ済み',
  issuer_dead: '失効済み（発行元）',
  issuer_missing: '発行元で未確認',
  planned_revoke: '廃止予定',
  active: '稼働中',
}

/** issuer_status が「発行元で死んでいる」ことを示すか（active 以外はすべて失効系として扱う） */
export function isIssuerDead(issuerStatus: string | null): boolean {
  return issuerStatus !== null && issuerStatus !== 'active'
}

/**
 * 表示ステータスを優先順で導出する。複数該当し得るため、主表示は最上位 1 つ、
 * 残りは badges に入れる（例: 廃止予定 かつ 発行元で失効 → 主表示は「失効済み（発行元）」）
 */
export function deriveCredentialDisplayStatus(
  input: CredentialDisplayStatusInput,
): CredentialDisplayStatus {
  const matched: CredentialDisplayStatusKey[] = []

  if (input.status === 'archived') matched.push('archived')
  if (isIssuerDead(input.issuerStatus)) matched.push('issuer_dead')
  if (input.issuerMissingSince !== null) matched.push('issuer_missing')
  if (input.plannedAction === 'revoke') matched.push('planned_revoke')
  if (matched.length === 0) matched.push('active')

  const [primary, ...rest] = matched
  return {
    key: primary!,
    label: LABELS[primary!],
    badges: rest.map((key) => ({ key, label: LABELS[key] })),
  }
}

export type ArchiveGuardInput = {
  sourceIntegrationId: string | null
  /** 由来のインテグレーションの status。null = 不明（行が無い等）は接続中とみなす */
  sourceIntegrationStatus: string | null
  issuerStatus: string | null
  issuerMissingSince: Date | string | null
}

/** §7 のガードに引っかかったときに API / UI で出す文言 */
export const ARCHIVE_BLOCKED_BY_ISSUER_MESSAGE =
  '発行元にまだ存在するため、アーカイブできません。先に発行元のコンソールでキーを失効・削除し、次回スキャンで消えたことを確認してからアーカイブしてください'

/**
 * 発行元同期対象の Credential をアーカイブしてよいか（spec-inventory-lifecycle.md §7）。
 * 「発行元に存在する」と確認できている間は拒否し、失効（状態が取れるクラス）または
 * 消失（存在が取れるクラス）が確認されたら許可する。由来のインテグレーションが
 * 切断済みなら同期が止まっているため、手動管理と同じく人間の判断に委ねる。
 * サービス層（409）と UI（ボタン無効化）で同じ判定を使う
 */
export function isArchiveBlockedByIssuer(input: ArchiveGuardInput): boolean {
  if (!input.sourceIntegrationId) return false
  if (input.sourceIntegrationStatus === 'disconnected') return false
  if (isIssuerDead(input.issuerStatus)) return false
  if (input.issuerMissingSince !== null) return false
  return true
}
