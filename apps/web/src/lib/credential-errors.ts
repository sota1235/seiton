import { NextResponse } from 'next/server'
import { CredentialServiceError, EnrichmentError } from '@seiton/db'
import { serviceConfigErrorResponse } from './service-config-errors'
import { managedInventoryErrorResponse } from './managed-inventory'

export type CredentialErrorOptions = {
  /**
   * NOT_FOUND を返すときの HTTP ステータス。
   * 既定は 404（操作対象のリソース自体が存在しない）。
   * 作成系のように「リクエストボディで参照した ID が存在しない」場合は 400 を指定する
   */
  notFoundStatus?: 400 | 404
}

function notFoundResponse(status: 400 | 404, message: string): NextResponse {
  // 404 は対象の存在有無を返すだけなので詳細は伏せ、400 は入力の誤りとして理由を返す
  return status === 404
    ? NextResponse.json({ error: 'Not Found' }, { status: 404 })
    : NextResponse.json({ error: message }, { status: 400 })
}

/**
 * CredentialServiceError / EnrichmentError / ServiceConfigError を HTTP レスポンスに変換する。
 * いずれにも該当しない場合は null を返す（呼び出し側で rethrow する）。
 *
 * Credential / Location の作成・更新系ルートはこの関数を通し、
 * エラーコードを追加したときに変換漏れが起きないようにする
 */
export function credentialErrorResponse(
  err: unknown,
  { notFoundStatus = 404 }: CredentialErrorOptions = {},
): NextResponse | null {
  const serviceConfigResponse = serviceConfigErrorResponse(err)
  if (serviceConfigResponse) return serviceConfigResponse

  // インテグレーション接続中のシステム管理レコードへのライフサイクル操作は 409
  const managedResponse = managedInventoryErrorResponse(err)
  if (managedResponse) return managedResponse

  if (err instanceof EnrichmentError) {
    switch (err.code) {
      case 'NOT_FOUND':
        return notFoundResponse(notFoundStatus, err.message)
      case 'ALREADY_LINKED':
        return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
      // 未知のコードは変換せず 500 にする（マッピング漏れに気づけるようにする）
      default:
        return null
    }
  }

  if (!(err instanceof CredentialServiceError)) return null

  // code を併せて返し、クライアントやテストが文言ではなく安定した識別子で分岐できるようにする
  switch (err.code) {
    case 'NOT_FOUND':
      return notFoundResponse(notFoundStatus, err.message)
    case 'DUPLICATE':
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    case 'ALREADY_LINKED':
      return NextResponse.json({ error: 'Already linked', code: err.code }, { status: 409 })
    case 'SCANNER_MANAGED':
    case 'INVALID_ADMIN':
      return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
    // 発行元に存在する同期対象のアーカイブ / 非アーカイブ行の復元 / アーカイブ済みへの宣言は、
    // 現在の状態との競合として 409
    case 'ISSUER_STILL_ACTIVE':
    case 'NOT_ARCHIVED':
    case 'ARCHIVED':
    case 'ALREADY_REPLACED':
    case 'INVALID_SUCCESSOR':
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    default:
      return null
  }
}
