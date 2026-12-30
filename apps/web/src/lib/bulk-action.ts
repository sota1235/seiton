import type { RunResult } from './run-in-order'

export type ActionResult =
  | { status: 'done' }
  /** failed はその対象だけの問題。halt は続けても失敗する見込みのため、残りを止める */
  | { status: Exclude<RunResult, 'done'>; message: string }

/** 選んだものへの 1 種類の操作。「対象になる条件」と「1 件の処理」を書けば、進み具合や失敗の表示は共通で済む */
export type BulkAction<T> = {
  id: string
  /** ボタンの文言。件数は、選んだうち実際に処理するもの */
  label: (count: number) => string
  runningLabel: string
  failedMessage: (count: number) => string
  /** 成功するたびに空ける時間。外部サービスの回数制限があるときに使う */
  intervalMs: number
  /** 失敗した理由を出す行のキー。この操作の対象にならなければ null */
  rowKeyOf: (target: T) => string | null
  run: (target: T) => Promise<ActionResult>
}

/** targets のうち、この操作の対象になるもの */
export function applicableTargets<T>(action: BulkAction<T>, targets: readonly T[]): T[] {
  return targets.filter((target) => action.rowKeyOf(target) !== null)
}
