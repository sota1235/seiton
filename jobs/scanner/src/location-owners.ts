import { loadOwnerDirectoryInTx, syncLocationOwnersInTx, type SyncLocationOwnersParams } from '@seiton/db'
import type { ScanLogCollector } from './scan-log-collector'
import { SYSTEM_ACTOR } from './scan-helpers'

/** スキャンのトランザクションの最初に呼び、結果を applyOwnerLabels に渡す */
export function loadOwnerDirectory(...args: Parameters<typeof loadOwnerDirectoryInTx>) {
  return loadOwnerDirectoryInTx(...args)
}

/** スキャン履歴に 1 件ずつ出す、決められなかったラベルの上限。残りは件数だけを出す */
const MAX_LISTED_LABELS = 20

const REASONS = {
  not_found: '一致するものがありません',
  ambiguous: '複数に一致するため決められません',
}

/**
 * 接続先のラベルを Location のオーナーチームと管理者に反映し、結果をスキャン履歴に残す。
 * 決められないラベル（退職した人の名前など）が残っていても取得は完全なので、警告（一部失敗）にはしない
 */
export async function applyOwnerLabels(
  tx: Parameters<typeof syncLocationOwnersInTx>[0],
  collector: ScanLogCollector,
  params: Omit<SyncLocationOwnersParams, 'actor'>,
): Promise<void> {
  const { changed, unresolved } = await syncLocationOwnersInTx(tx, { ...params, actor: SYSTEM_ACTOR })

  if (changed > 0) {
    collector.info(`ラベルに合わせて、Location ${changed} 件のオーナーチームと管理者を更新しました`, { changed })
  }
  for (const { key, value, reason, locationCount, exampleIdentifier } of unresolved.slice(0, MAX_LISTED_LABELS)) {
    if (value === null) {
      // 値を残さない代わりに、確かめる場所が分かるようにする
      collector.info(
        `アノテーション「${key}」の値を、チームやユーザーと対応付けられませんでした: ${REASONS[reason]}（${exampleIdentifier} など、Location ${locationCount} 件）`,
        { key, reason, locationCount, exampleIdentifier },
      )
      continue
    }
    collector.info(
      `ラベル「${key}」の値「${value}」を、チームやユーザーと対応付けられませんでした: ${REASONS[reason]}（Location ${locationCount} 件）`,
      { key, value, reason, locationCount },
    )
  }
  if (unresolved.length > MAX_LISTED_LABELS) {
    collector.info(`対応付けられなかったラベルの値が、ほかに ${unresolved.length - MAX_LISTED_LABELS} 件あります`)
  }
}
