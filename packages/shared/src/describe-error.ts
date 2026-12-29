const MAX_CAUSE_DEPTH = 5

/**
 * ログに出すエラーの説明。スタックトレースと、原因を調べるのに使う code / status だけを取り出す。
 *
 * エラーオブジェクトをそのまま console に渡すと、HTTP クライアントのエラーが持つリクエスト
 * （Authorization ヘッダーなど）や、不正な URL のエラーが持つ入力値（接続文字列など）まで出力される。
 */
export function describeError(err: unknown): string {
  return describe(err, 0)
}

function describe(err: unknown, depth: number): string {
  if (typeof err !== 'object' || err === null) return String(err)

  const { message, stack, cause } = err as { message?: unknown; stack?: unknown; cause?: unknown }
  const text =
    typeof stack === 'string' && stack ? stack : typeof message === 'string' ? message : 'Unknown error (not an Error object)'
  const codes = (['code', 'status', 'statusCode'] as const).flatMap((key) => {
    const value = (err as Record<string, unknown>)[key]
    return typeof value === 'string' || typeof value === 'number' ? [`${key}=${value}`] : []
  })

  const lines = codes.length > 0 ? `${text}\n  (${codes.join(', ')})` : text
  if (cause === undefined || cause === null || depth >= MAX_CAUSE_DEPTH) return lines
  return `${lines}\nCaused by: ${describe(cause, depth + 1)}`
}
