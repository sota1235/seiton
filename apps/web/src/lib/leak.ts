import type { LeakDetail } from '@seiton/db'
import type { LeakDismissalReason } from '@seiton/shared'

/** 漏洩したキーの画面で共通に使う型・文言（docs/specs/spec-leak-matching.md §5） */

type SerializeDates<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] }

/** API が返す LeakDetail。JSON では Date が文字列になる */
export type LeakView = Omit<LeakDetail, 'dismissal' | 'places'> & {
  dismissal: SerializeDates<NonNullable<LeakDetail['dismissal']>> | null
  places: SerializeDates<LeakDetail['places'][number]>[]
}

export const LEAK_DISMISSAL_REASON_LABELS: Record<LeakDismissalReason, string> = {
  test: 'テスト用・見本のキー',
  revoked: '失効を発行元で確認した',
  accepted: 'リスクを受け入れる',
}

/** コミット時点のファイルを開く URL の、リポジトリとコミットの間の部分。書式が分かるホストだけ */
const BLOB_PATHS: Record<string, string> = {
  'github.com': 'blob',
  'gitlab.com': '-/blob',
}

/** 見つかった場所を開く URL。ホストが分からないか、書式を知らなければ null */
export function leakPlaceUrl(
  place: Pick<LeakView['places'][number], 'repository' | 'repositoryHost' | 'path' | 'line' | 'commitSha'>,
): string | null {
  const { repository, repositoryHost, path, line, commitSha } = place
  if (repositoryHost === null || !Object.hasOwn(BLOB_PATHS, repositoryHost)) return null
  const file = path.split('/').map(encodeURIComponent).join('/')
  return `https://${repositoryHost}/${repository}/${BLOB_PATHS[repositoryHost]}/${commitSha}/${file}#L${line}`
}

/** 台帳にあるキーについて、何をすれば解消するか */
export function credentialLeakGuidance(
  leak: Pick<LeakView, 'state' | 'isSynced' | 'serviceName'>,
  hasLinkedLocations: boolean,
): string {
  if (leak.state === 'resolved') {
    return leak.isSynced
      ? '発行元で失効したか、発行元の一覧から消えたため、タスクには出していません。'
      : 'アーカイブ済みか、失効済みのため、タスクには出していません。'
  }
  if (leak.state === 'inactive') {
    return `無効化済みですが、${leak.serviceName} で有効に戻せる状態です。不要なら削除してください。${
      leak.isSynced ? '削除を確認するとタスクから消えます。' : '削除したら、アーカイブするとタスクから消えます。'
    }`
  }
  return [
    leak.isSynced ? '今も使えるキーです。' : '',
    'ファイルを消しても Git の履歴に残るため、',
    hasLinkedLocations ? '紐付けされた Location のキーを差し替えてから、' : '',
    '発行元で失効させてください。',
    leak.isSynced ? '失効を確認するとタスクから消えます。' : '失効させたら、アーカイブするとタスクから消えます。',
  ].join('')
}
