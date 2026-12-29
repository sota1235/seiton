import { type NextRequest, NextResponse } from 'next/server'
import type { z } from 'zod'
import { secretInputResponse, type SecretFields } from './secret-input'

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
  /** リクエストボディのスキーマ。検証に失敗すると 400 `{ error: <flatten()> }`、JSON でなければ 400 `INVALID_JSON` */
  body?: B
  /** キーの値を受け取ってよい項目。指定しない項目に値が入っていれば 400 で拒否する */
  secretFields?: SecretFields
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
 * リクエストボディを JSON として読む。空のボディも含め、JSON でなければ 400 のレスポンスを返す。
 * 通信の切断など、送られた内容と関係のない失敗はそのまま投げる
 */
export async function readJsonBody(req: NextRequest): Promise<unknown> {
  try {
    return await req.json()
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err
    return NextResponse.json(
      { error: 'リクエストのボディを JSON として読み取れません', code: 'INVALID_JSON' },
      { status: 400 },
    )
  }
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
    const json = await readJsonBody(req)
    if (json instanceof NextResponse) return json
    const parsed = options.body.safeParse(json)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
    }
    const rejected = secretInputResponse(parsed.data, options.secretFields)
    if (rejected) return rejected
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
