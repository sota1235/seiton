/**
 * 1Password 同期対象の警告判定（spec-integration-1password.md §4.4 / §5.4）。
 *
 * スキャナが書き込む事実（missing_since / last_seen_at / last_tagged_at）から導出する
 * 純粋関数。API レスポンスに載せ、UI はこのフラグでバッジを出し分ける。
 */

export type OnePasswordSyncTargetWarnings = {
  /** Vault は見えているのにアイテムが見つからない（1Password 側で削除・アーカイブ・移動） */
  notFound: boolean
  /** アイテムは存在するが同期タグが外れている。同期は継続し、除外は明示操作でのみ行う */
  tagMissing: boolean
}

export function deriveOnePasswordSyncTargetWarnings(target: {
  lastSeenAt: Date | null
  lastTaggedAt: Date | null
  missingSince: Date | null
}): OnePasswordSyncTargetWarnings {
  const notFound = target.missingSince !== null

  // タグ付き検出（lastTaggedAt）が最後の検出（lastSeenAt）より古い＝直近はタグなしで検出された。
  // 同一スキャン内では両方に同じ時刻が入るため、厳密な小なり比較で判定できる
  const tagMissing =
    !notFound &&
    target.lastSeenAt !== null &&
    (target.lastTaggedAt === null || target.lastTaggedAt.getTime() < target.lastSeenAt.getTime())

  return { notFound, tagMissing }
}
