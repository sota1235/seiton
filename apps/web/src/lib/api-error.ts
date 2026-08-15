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
