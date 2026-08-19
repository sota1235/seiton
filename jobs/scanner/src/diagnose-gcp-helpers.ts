/**
 * diagnose-gcp.ts の純粋ロジック部分。
 *
 * diagnose-gcp.ts は import しただけで main() が走る CLI エントリーポイントのため、
 * テスト可能なロジックはここに分離している。
 */

export type DiagnoseArgs = { key: string; org: string | null; project: string | null; maxProjects: number }

export type ParseArgsResult = { ok: true; args: DiagnoseArgs } | { ok: false; error: string }

const KNOWN_FLAGS = new Set(['--key', '--org', '--project', '--max-projects'])

export function parseDiagnoseArgs(argv: string[]): ParseArgsResult {
  const args: DiagnoseArgs = { key: '', org: null, project: null, maxProjects: 10 }

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i] as string
    if (!KNOWN_FLAGS.has(flag)) {
      return { ok: false, error: `不明なオプションです: ${flag}` }
    }

    const value = argv[i + 1]
    // 次のトークンがフラグなら値がない（--key --org 123 のような打ち間違い）
    if (value === undefined || KNOWN_FLAGS.has(value)) {
      return { ok: false, error: `${flag} に値が指定されていません` }
    }
    i++

    switch (flag) {
      case '--key':
        args.key = value
        break
      case '--org':
        args.org = value
        break
      case '--project':
        args.project = value
        break
      case '--max-projects': {
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 1) {
          return { ok: false, error: `--max-projects には 1 以上の整数を指定してください: ${value}` }
        }
        args.maxProjects = parsed
        break
      }
    }
  }

  return { ok: true, args }
}

export function describeError(err: unknown): string {
  if (typeof err !== 'object' || err === null) return String(err)
  const message = err instanceof Error ? err.message : String(err)
  const code = 'code' in err ? String((err as { code: unknown }).code) : null
  const status = 'status' in err ? String((err as { status: unknown }).status) : null
  const parts = [code ? `code=${code}` : null, status ? `status=${status}` : null].filter(Boolean)
  return parts.length > 0 ? `[${parts.join(' ')}] ${message}` : message
}

export function hint(err: unknown): string | null {
  const message = err instanceof Error ? err.message : String(err)
  if (/DECODER routines|unsupported/i.test(message)) {
    return 'サービスアカウントキーの private_key をパースできていません。キー JSON をダウンロードし直してください'
  }
  if (/Invalid JWT Signature/i.test(message)) {
    return 'private_key が Google 側の公開鍵と一致していません。キーが削除済みか、JSON が別の鍵と混ざっています。キーを作り直してください'
  }
  if (/Token must be a short-lived token|JWT.*expired|iat|exp/i.test(message) && /invalid[_ ]grant/i.test(message)) {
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
