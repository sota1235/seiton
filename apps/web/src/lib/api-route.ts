import { type NextRequest, NextResponse } from 'next/server'
import type { z } from 'zod'

export type RouteContext = { params: Promise<Record<string, string>> }
export type RouteHandler = (req: NextRequest, ctx: RouteContext) => Promise<Response>

type AnySchema = z.ZodTypeAny
/** スキーマ未指定なら undefined、指定時はパース後の型 */
type Output<S> = S extends AnySchema ? z.output<S> : undefined

/**
 * Route Handler の共通前処理の宣言。
 * 認証ラッパー（withAuth / withInternalAuth）に渡し、各ルートで繰り返していた
 * 「params の検証 → body の検証 → サービス層エラーの変換」をラッパー側で行う。
 */
export type RouteOptions<P extends AnySchema | undefined, B extends AnySchema | undefined> = {
  /** パスパラメータのスキーマ。検証に失敗すると 400 `{ error: 'Bad Request' }` */
  params?: P
  /**
   * リクエストボディのスキーマ。検証に失敗すると 400 `{ error: <flatten()> }`。
   * ボディが JSON として読めない場合（不正な JSON・空のボディ）は 400 `{ error: 'Invalid JSON' }`
   */
  body?: B
  /**
   * サービス層の例外を HTTP レスポンスに変換する（`credentialErrorResponse` 等）。
   * null を返した例外はそのまま rethrow され、500 として顕在化する
   */
  mapError?: (err: unknown) => NextResponse | null
}

/** ハンドラが受け取る入力。認証コンテキストに検証済みの params / body と生のリクエストを加えたもの */
export type RouteInput<Ctx, P, B> = Ctx & {
  req: NextRequest
  params: Output<P>
  body: Output<B>
}

/**
 * RouteOptions に従って params / body を検証し、ハンドラを実行する。
 * 検証の順序（params → body）と失敗時のレスポンスは、各ルートが手書きしていた形に揃えている。
 */
export async function runRoute<Ctx, P extends AnySchema | undefined, B extends AnySchema | undefined>(
  req: NextRequest,
  ctx: RouteContext,
  authCtx: Ctx,
  options: RouteOptions<P, B>,
  handler: (input: RouteInput<Ctx, P, B>) => Promise<Response>,
): Promise<Response> {
  let params: unknown = undefined
  if (options.params) {
    const parsed = options.params.safeParse(await ctx.params)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
    }
    params = parsed.data
  }

  let body: unknown = undefined
  if (options.body) {
    // JSON として読めないボディは呼び出し側の誤りなので 400 にする
    //（例外のままにすると 500 になり、サーバー側の障害と区別できない）
    let json: unknown
    try {
      json = await req.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }
    const parsed = options.body.safeParse(json)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
    }
    body = parsed.data
  }

  const input = { ...authCtx, req, params, body } as RouteInput<Ctx, P, B>
  if (!options.mapError) return handler(input)

  try {
    return await handler(input)
  } catch (err) {
    const res = options.mapError(err)
    if (res) return res
    throw err
  }
}
