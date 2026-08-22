import { parseArgs } from 'node:util'
import { classifyScannerError } from './scanner-error'

/**
 * diagnose-gcp.ts の純粋ロジック部分。
 *
 * diagnose-gcp.ts は import しただけで main() が走る CLI エントリーポイントのため、
 * テスト可能なロジックはここに分離している。
 */

export type DiagnoseArgs = { key: string; org: string | null; project: string | null; maxProjects: number }

export type ParseArgsResult = { ok: true; args: DiagnoseArgs } | { ok: false; error: string }

export function parseDiagnoseArgs(argv: string[]): ParseArgsResult {
  let values: { key?: string; org?: string; project?: string; 'max-projects'?: string }
  try {
    ;({ values } = parseArgs({
      args: argv,
      options: {
        key: { type: 'string' },
        org: { type: 'string' },
        project: { type: 'string' },
        'max-projects': { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    }))
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }

  if (!values.key) {
    return { ok: false, error: '--key <service account key json path> は必須です' }
  }
  if (!values.org && !values.project) {
    return { ok: false, error: '--org もしくは --project のいずれかを指定してください' }
  }
  // スキャナー本体は両方設定時に Organization を優先するが、CLI で両方渡すのは
  // 大抵どちらかの打ち間違い。黙って片方を選ぶと本体と挙動がずれるため明示的に弾く
  if (values.org && values.project) {
    return {
      ok: false,
      error: '--org と --project は同時に指定できません（スキャナー本体は Organization 優先で動作します）',
    }
  }

  let maxProjects = 10
  if (values['max-projects'] !== undefined) {
    const parsed = Number(values['max-projects'])
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { ok: false, error: `--max-projects には 1 以上の整数を指定してください: ${values['max-projects']}` }
    }
    maxProjects = parsed
  }

  return {
    ok: true,
    args: { key: values.key, org: values.org ?? null, project: values.project ?? null, maxProjects },
  }
}

export function describeError(err: unknown): string {
  // エラー形状の解釈（gRPC code / HTTP status / message）はスキャナー本体と同じ実装を使う
  const { status, message } = classifyScannerError(err)
  return status !== null ? `[code=${status}] ${message}` : message
}

export function hint(err: unknown): string | null {
  const message = err instanceof Error ? err.message : String(err)
  if (/DECODER routines.*unsupported|error:1E08010C/i.test(message)) {
    return 'サービスアカウントキーの private_key をパースできていません。キー JSON をダウンロードし直してください'
  }
  if (/Invalid JWT Signature/i.test(message)) {
    return 'private_key が Google 側の公開鍵と一致していません。キーが削除済みか、JSON が別の鍵と混ざっています。キーを作り直してください'
  }
  if (/Token must be a short-lived token|JWT.*expired|\b(iat|exp)\b/i.test(message) && /invalid[_ ]grant/i.test(message)) {
    return 'ローカルの時刻がずれている可能性があります（JWT の有効期間が不正）。時刻同期を確認してください'
  }
  // Google の OAuth エラーは invalid_grant（アンダースコア）で返る
  if (/account not found|invalid[_ ]grant/i.test(message)) {
    return 'サービスアカウント自体が削除・無効化されているか、キーが失効しています'
  }
  if (/UNAUTHENTICATED|invalid authentication credentials/i.test(message)) {
    return 'トークンが Google に受け付けられていません。キーの失効・削除、サービスアカウントの無効化、時刻ずれのいずれかを確認してください'
  }
  if (/SERVICE_DISABLED|has not been used in project|is disabled/i.test(message)) {
    return 'そのプロジェクトで対象の API が無効。API を有効化してください（メッセージ内の有効化 URL を参照）'
  }
  if (/PERMISSION_DENIED|permission|403/i.test(message)) {
    return 'サービスアカウントに必要なロールが付与されていない可能性があります'
  }
  if (/NOT_FOUND|404/i.test(message)) {
    return 'リソース ID（組織 ID / プロジェクト ID）が誤っているか、参照権限がありません'
  }
  return null
}

/** Google 側に公開されている鍵との照合結果 */
export type KeyMatchResult =
  | { kind: 'matched'; keyId: string }
  | { kind: 'matched_without_key_id'; keyId: string }
  | { kind: 'key_id_mismatch'; actualKeyId: string; declaredKeyId: string }
  | { kind: 'not_found'; publishedIds: string[] }

export function judgeKeyMatch(
  matchedId: string | undefined,
  declaredKeyId: string | null,
  publishedIds: string[],
): KeyMatchResult {
  if (!matchedId) {
    return { kind: 'not_found', publishedIds }
  }
  if (declaredKeyId === null) {
    // private_key_id を持たない JSON でも鍵自体が一致すれば有効
    return { kind: 'matched_without_key_id', keyId: matchedId }
  }
  if (matchedId === declaredKeyId) {
    return { kind: 'matched', keyId: matchedId }
  }
  return { kind: 'key_id_mismatch', actualKeyId: matchedId, declaredKeyId }
}
