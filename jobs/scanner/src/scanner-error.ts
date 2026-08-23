// スキャナ共通のエラー分類・ログ出力。
// 各プロバイダの SDK / API が返すエラー形状（GitHub Octokit・googleapis REST の
// status、Google Cloud SDK の gRPC code、AWS SDK v3 の $metadata、fetch ベースの
// 自作エラー）を横断して扱うプロバイダ非依存のロジックのため、特定プロバイダの
// fetch モジュールには置かない。DB にも触れない（fetch 層から import されるため、
// collector は型のみ import する）。

import type { ScanLogCollector } from './scan-log-collector'

// gRPC ステータスコード (Google Cloud SDK が使用)
const GRPC_PERMISSION_DENIED = 7
const GRPC_NOT_FOUND = 5
const GRPC_UNAUTHENTICATED = 16

export function classifyScannerError(err: unknown): { status: number | null; message: string; isPermissionError: boolean } {
  if (typeof err !== 'object' || err === null) {
    return { status: null, message: String(err), isPermissionError: false }
  }

  // gaxios 等は Error でないオブジェクトで reject することがあるため message プロパティも見る
  const message =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : String(err)

  // HTTP ステータスコード (GitHub Octokit / googleapis REST)
  if ('status' in err && typeof (err as { status: unknown }).status === 'number') {
    const status = (err as { status: number }).status
    return { status, message, isPermissionError: status === 403 || status === 404 }
  }

  // AWS SDK v3 は status / code を持たず、$metadata.httpStatusCode に HTTP ステータスを入れる。
  // ここで拾わないと AccessDeniedException が「Unexpected error」に落ちて権限不足と区別できない
  if ('$metadata' in err) {
    const metadata = (err as { $metadata: unknown }).$metadata
    if (typeof metadata === 'object' && metadata !== null) {
      const httpStatusCode = (metadata as { httpStatusCode?: unknown }).httpStatusCode
      if (typeof httpStatusCode === 'number') {
        return {
          status: httpStatusCode,
          message,
          isPermissionError: httpStatusCode === 403 || httpStatusCode === 404,
        }
      }
    }
  }

  // gRPC ステータスコード (Google Cloud @google-cloud/* SDK)
  if ('code' in err && typeof (err as { code: unknown }).code === 'number') {
    const code = (err as { code: number }).code
    const isPermission = code === GRPC_PERMISSION_DENIED || code === GRPC_NOT_FOUND || code === GRPC_UNAUTHENTICATED
    return { status: code, message, isPermissionError: isPermission }
  }

  return { status: null, message, isPermissionError: false }
}

export function logScannerError(context: string, err: unknown, collector?: ScanLogCollector): void {
  const { status, message, isPermissionError } = classifyScannerError(err)
  const line = isPermissionError
    ? `Permission error (code ${status}) ${context}: ${message}`
    : status !== null
      ? `Error (code ${status}) ${context}: ${message}`
      : `Unexpected error ${context}: ${message}`

  // collector があれば scan_log_entries に記録する（console 出力も collector が担う）。
  // ここに来る失敗はいずれもスキャンを続行する部分失敗のため warn として記録し、
  // スキャン全体のステータスを partial にする
  if (collector) {
    collector.warn(line, { context, ...(status !== null ? { status } : {}) })
    return
  }

  if (isPermissionError) {
    console.warn(`[scanner] ${line}`)
  } else {
    console.error(`[scanner] ${line}`)
  }
}
