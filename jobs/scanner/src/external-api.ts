/**
 * 外部 API への HTTP リクエスト 1 回の制限時間。
 *
 * 制限時間を指定しない fetch は、応答しない相手に対して 1 リクエストごとに分単位で
 * 待ち続け、その間スキャン（と、同じドレインで順番を待つ他のスキャン）が止まる。
 * 一覧 API は通常数秒で返るため、余裕を見て 30 秒で打ち切る
 */
export const EXTERNAL_API_TIMEOUT_MS = 30_000

export type JsonResponse = {
  response: Response
  /** JSON として読んだ本文。読めなかった場合は null */
  body: unknown
  /** 本文を JSON として読めなかったときの原因。読めた場合は付かない */
  bodyError?: unknown
}

/**
 * 制限時間付きでリクエストし、本文を JSON として読む（SDK を使わず fetch で直接叩く API 用）。
 *
 * - 制限時間は本文の受信完了までを含む（ヘッダだけ返して本文を流さない相手でも止まらない）
 * - JSON でない本文（ゲートウェイエラーの HTML 等）は body: null と bodyError を返し、
 *   どう扱うかは呼び出し側が決める
 * - 制限時間を超えた場合は、どこへのリクエストかが分かるエラーで reject する
 *   （エラーにクエリ文字列・ヘッダは含めない）
 */
export async function fetchJsonWithTimeout(
  url: URL,
  init: RequestInit,
  timeoutMs: number = EXTERNAL_API_TIMEOUT_MS,
): Promise<JsonResponse> {
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal })
    try {
      return { response, body: await response.json() }
    } catch (err) {
      // 受信中に打ち切られた場合は「JSON でない応答」と混同せず、時間切れとして失敗させる
      if (signal.aborted) throw err
      return { response, body: null, bodyError: err }
    }
  } catch (err) {
    if (signal.aborted) {
      throw new Error(`Request to ${url.host}${url.pathname} timed out after ${timeoutMs / 1000}s`, { cause: err })
    }
    throw err
  }
}
