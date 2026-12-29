/**
 * 作成系ダイアログの送信結果。
 * 失敗時はダイアログ内にそのまま表示できるメッセージを持たせ、
 * サーバーが返した理由（重複・管理者不正など）を握り潰さないようにする
 */
export type SubmitResult = { ok: true } | { ok: false; error: string }

/**
 * エラーレスポンスから表示用のメッセージを取り出す。
 * API はエラーを `{ error: string }` で返すが、Zod のバリデーションエラーだけは
 * `{ error: { fieldErrors, formErrors } }` のオブジェクトになるため、
 * 文字列のときだけ採用し、それ以外は呼び出し側の fallback を使う
 */
export async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
  const data: unknown = await res.json().catch(() => null)
  const error = (data as { error?: unknown } | null)?.error
  return typeof error === 'string' ? error : fallback
}

/**
 * 変更系 API（作成・更新・削除）を呼び出し、失敗したら理由を alert で知らせる。
 *
 * 失敗は「レスポンスが ok でない」と「fetch 自体の例外（ネットワーク断など）」の両方。
 * 理由はサーバーが返した `{ error: string }` を優先し、なければ `fallback` を使う。
 * 成功時は Response を返し、失敗時は null を返す（ダイアログ側が入力を保持できるよう、
 * 呼び出し側はこれを見て早期 return する）。
 * `json` を指定すると JSON ボディと Content-Type をまとめて設定する。
 */
export async function mutateOrAlert(
  url: string,
  init: RequestInit & { json?: unknown },
  fallback: string,
): Promise<Response | null> {
  const { json, ...rest } = init
  const request: RequestInit =
    json === undefined
      ? rest
      : {
          ...rest,
          headers: { 'Content-Type': 'application/json', ...(rest.headers ?? {}) },
          body: JSON.stringify(json),
        }
  let message = fallback
  try {
    const res = await fetch(url, request)
    if (res.ok) return res
    message = await apiErrorMessage(res, fallback)
  } catch (err) {
    // 通信の失敗。ブラウザの英語のメッセージは出さず、fallback を使う
    console.error(err)
  }
  alert(message)
  return null
}
