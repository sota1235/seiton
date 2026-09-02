/** 手動スキャン開始時点のインテグレーション状態のスナップショット */
export type ScanSnapshot = {
  updatedAtMs: number
  lastScannedAtMs: number | null
  startedAtMs: number
}

/** 一覧 API が返すインテグレーションのうち、完了判定に使う項目 */
export type ScanPollTarget = {
  updatedAt: string
  lastScannedAt: string | null
  lastError: string | null
}

export type ScanCompletion =
  | { state: 'pending' }
  | { state: 'success' }
  | { state: 'failed'; message: string }
  | { state: 'timeout'; message: string }
  | { state: 'gone'; message: string }

/** ジョブのリトライ分を含めても終わっているはずの時間。これを過ぎたら完了待ちを打ち切る */
export const SCAN_COMPLETION_TIMEOUT_MS = 30 * 60 * 1000

/**
 * ポーリング 1 回分の結果からスキャンの完了状態を判定する。
 *
 * 成功・失敗いずれも integrations.updatedAt が更新される。成功時は lastScannedAt も
 * 更新されるため、updatedAt が変わったのに lastScannedAt が変わっていなければ失敗と判定し
 * lastError を表示する。一覧 API から消えている（切断された）場合は待ち続けても
 * 完了しないため打ち切る
 */
export function resolveScanCompletion(
  snapshot: ScanSnapshot,
  current: ScanPollTarget | undefined,
  nowMs: number,
): ScanCompletion {
  if (nowMs - snapshot.startedAtMs > SCAN_COMPLETION_TIMEOUT_MS) {
    return {
      state: 'timeout',
      message: 'スキャンの完了を確認できませんでした。ページを再読み込みしてください',
    }
  }
  if (!current) {
    return {
      state: 'gone',
      message: 'インテグレーションが見つかりません。切断された可能性があります。ページを再読み込みしてください',
    }
  }
  if (new Date(current.updatedAt).getTime() === snapshot.updatedAtMs) {
    return { state: 'pending' }
  }
  const scannedAtMs = current.lastScannedAt ? new Date(current.lastScannedAt).getTime() : null
  if (scannedAtMs === snapshot.lastScannedAtMs) {
    return { state: 'failed', message: current.lastError ?? 'スキャンに失敗しました' }
  }
  return { state: 'success' }
}
