import { and, eq, type SQL } from 'drizzle-orm'
import type { Session } from 'next-auth'
import type { JWT } from 'next-auth/jwt'
import { db, users } from '@seiton/db'
import type { UserRole } from '@seiton/shared'
import { SESSION_CHECK_UNAVAILABLE } from './session-error'

/**
 * セッション（Auth.js の JWT）の発行と検証。
 *
 * セッションは Cookie に入った JWT で、サーバー側に保存していない。そのままでは発行した後に
 * 取り消せないため、セッションを読むたびに DB 上のユーザーの状態と照らし合わせ、
 * 無効にすべきものは破棄する（Auth.js の jwt コールバックが null を返すとセッションが無くなる）。
 * proxy・サーバーコンポーネント・API のどこで読んでも同じ検証を通る
 */

/**
 * セッションの有効期間（秒）。サインインからこの時間が過ぎると、操作を続けていても失効し、
 * Google でのサインインをやり直すことになる。
 *
 * Auth.js の既定では、アクセスのたびに期限が延びる（30 日）。使い続けている限り失効しないため、
 * Google 側でアカウントが停止・削除されても、seiton には入り続けられてしまう。
 * 期限を延ばさず、定期的に Google の認証を通し直させることで、その期間を区切る
 */
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60

/**
 * セッションの確認で DB の応答を待つ上限（ミリ秒）。超えたら「確認できなかった」として扱う。
 *
 * DB が接続を拒否すればすぐに失敗するが、応答が返ってこない場合（フェイルオーバー中・経路で
 * パケットが捨てられている等）は、ドライバの接続タイムアウト（30 秒）まで、問い合わせが
 * 止まった場合はいつまでも待ち続ける。この確認は proxy がリクエストのたびに行うため、
 * 上限が無いと、サインイン済みの全員の画面が公開ページ（/login・/docs）も含めて固まる。
 * 起動直後の最初の接続（TLS・認証を含む）でも超えない長さにしている
 */
export const SESSION_CHECK_TIMEOUT_MS = 5_000

/** セッションの検証に使う、DB 上のユーザーの状態 */
export type SessionUser = {
  id: string
  organizationId: string
  role: UserRole
  deactivatedAt: Date | null
  sessionVersion: number
}

const SESSION_USER_COLUMNS = {
  id: true,
  organizationId: true,
  role: true,
  deactivatedAt: true,
  sessionVersion: true,
} as const

async function findSessionUser(where: SQL | undefined): Promise<SessionUser | undefined> {
  return db.query.users.findFirst({ where, columns: SESSION_USER_COLUMNS })
}

/**
 * findSessionUser と同じ。ただし上限の時間を過ぎても応答が無ければ、例外で打ち切る。
 * 打ち切るのは待つことだけで、問い合わせそのものは取り消さない（後から返ってきた結果は捨てる）
 */
async function findSessionUserWithin(
  where: SQL | undefined,
  timeoutMs: number,
): Promise<SessionUser | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The database did not respond within ${timeoutMs} ms`)),
      timeoutMs,
    )
  })
  try {
    // 打ち切った後で問い合わせが失敗しても、race がその結果を受け取っているため、
    // 誰にも処理されない例外（unhandledRejection）にはならない
    return await Promise.race([findSessionUser(where), timeout])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * サインインしたユーザーのセッションを発行する。サインインさせない場合は null。
 *
 * サインインの可否は signIn コールバック（sign-in-callback.ts）が先に判定しているが、
 * ここでも無効化されたユーザーにはセッションを発行しない
 */
export function issueSessionToken(
  token: JWT,
  user: SessionUser | undefined,
  nowSeconds: number,
): JWT | null {
  if (!user || user.deactivatedAt) return null
  return {
    ...token,
    userId: user.id,
    organizationId: user.organizationId,
    role: user.role,
    sessionVersion: user.sessionVersion,
    signedInAt: nowSeconds,
  }
}

/** サインインから有効期間が過ぎているか（DB を見ずに判定できる） */
export function isSessionExpired(token: JWT, nowSeconds: number): boolean {
  const { signedInAt } = token
  // サインインの時刻を持たないセッション（この仕組みを入れる前に発行したもの）は、
  // いつのものか分からないため期限切れとして扱う
  if (typeof signedInAt !== 'number' || !Number.isFinite(signedInAt)) return true
  return nowSeconds - signedInAt >= SESSION_MAX_AGE_SECONDS
}

/**
 * 発行済みのセッションを、DB 上のユーザーの最新の状態と照らして検証する。
 * 有効ならロールを最新にしたトークンを、無効なら null を返す。
 *
 * 無効になるのは次の場合:
 * - サインインから有効期間が過ぎた
 * - ユーザーが存在しない・別の組織に属している（DB を作り直した場合など）
 * - ユーザーが無効化されている
 * - 無効化より前に発行されたセッション（有効化しても、それ以前のセッションは使えるようにしない。
 *   乗っ取りを疑って無効化したアカウントを戻したときに、盗まれたセッションまで戻さないため）
 */
export function refreshSessionToken(
  token: JWT,
  user: SessionUser | undefined,
  nowSeconds: number,
): JWT | null {
  if (isSessionExpired(token, nowSeconds)) return null
  if (!user || user.id !== token.userId) return null
  if (user.organizationId !== token.organizationId) return null
  if (user.deactivatedAt) return null
  if (user.sessionVersion !== token.sessionVersion) return null
  // ロールの変更は、サインインし直さなくても次のアクセスから反映する
  return { ...token, role: user.role }
}

/**
 * Auth.js の jwt コールバック。サインインの直後と、セッションを読むたびに呼ばれる。
 * null を返すと、Auth.js はセッションを無いものとして扱い、Cookie を削除する。
 *
 * DB に問い合わせできなかった場合（接続できない・SESSION_CHECK_TIMEOUT_MS 以内に応答が無い等）は、
 * 有効とも無効とも決めない。
 * - 有効として通すと、無効化したユーザーが DB の障害中は使い続けられる
 * - 無効として破棄する（null を返す・例外を投げる）と、DB が一瞬つながらなかっただけで、
 *   その間にアクセスした全員がサインアウトされる
 * そのため、Cookie は残したまま `sessionCheckFailed` の印を付けて返す。印の付いたセッションは
 * sessionCallback がユーザーを特定できない形にし、proxy と API が 503 を返す。
 * 印は次に読むときに外し、あらためて確認する
 */
export async function sessionTokenCallback({
  token,
  user,
}: {
  token: JWT
  /** サインインの直後にだけ渡される（Google のプロフィール） */
  user?: { email?: string | null } | null
}): Promise<JWT | null> {
  const nowSeconds = Math.floor(Date.now() / 1000)

  if (user) {
    // サインインの途中で DB に問い合わせできなければ、例外のままサインインを失敗させる
    const dbUser = user.email ? await findSessionUser(eq(users.email, user.email)) : undefined
    return issueSessionToken(token, dbUser, nowSeconds)
  }

  // 前回の確認に失敗した印は持ち越さない
  const current: JWT = { ...token }
  delete current.sessionCheckFailed

  // 期限切れ・ユーザーや組織を特定できないセッションは、DB を見るまでもなく無効
  if (isSessionExpired(current, nowSeconds) || !current.userId || !current.organizationId) return null

  let dbUser: SessionUser | undefined
  try {
    dbUser = await findSessionUserWithin(
      and(eq(users.id, current.userId), eq(users.organizationId, current.organizationId)),
      SESSION_CHECK_TIMEOUT_MS,
    )
  } catch (err) {
    console.error('[session] Failed to check the session against the database:', err)
    return { ...current, sessionCheckFailed: true }
  }
  return refreshSessionToken(current, dbUser, nowSeconds)
}

/**
 * Auth.js の session コールバック。auth() が返すセッションに、アプリが使う項目を載せる。
 *
 * DB と照らし合わせられなかったセッションには、ユーザーを特定する項目を載せない。
 * `session.error` を見ていない呼び出し元でも、サインインしていない場合と同じ扱いになる
 *（ID・組織が空のため。確認できていないセッションで操作させない）
 */
export function sessionCallback<S extends Session>({ session, token }: { session: S; token: JWT }): S {
  if (token.sessionCheckFailed) {
    session.user.id = ''
    session.user.organizationId = ''
    session.user.role = 'member'
    session.error = SESSION_CHECK_UNAVAILABLE
    return session
  }
  session.user.id = token.userId ?? ''
  session.user.organizationId = token.organizationId ?? ''
  session.user.role = token.role ?? 'member'
  return session
}
