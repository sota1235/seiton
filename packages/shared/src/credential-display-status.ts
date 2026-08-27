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
  archived: 'アーカイブ',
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
