export type PageAccessInput = {
  /** クエリを含まないパス。必ず `/` で始まる */
  pathname: string
  isLoggedIn: boolean
  /** API トークンの形をしたヘッダがある。有効かどうかはここでは分からない */
  hasApiToken: boolean
}

/** `unauthorized` は、ログイン画面へ送らずに 401 で断る。API のリクエストにだけ返す */
export type PageAccessDecision = 'pass' | 'redirect_to_login' | 'redirect_from_login' | 'unauthorized'

/**
 * ログインしていなくても開ける画面。配下のパスも含む。
 * `/docs` は、組織に入る前の人も読めるようにする（docs/specs/spec-user-docs.md §5.1）
 */
const PUBLIC_PAGES = ['/login', '/docs']

const CLI_AUTH_PATHS = ['/api/cli/auth/exchange', '/api/cli/auth/refresh', '/api/cli/auth/revoke']

/**
 * リクエストを通すか、ログイン画面へ送るか、401 で断るかを決める。proxy.ts がすべてのページと API の手前で呼ぶ。
 *
 * この判定は formal/Seiton/PageAccess.lean に同じものがあり、性質を証明している。
 * 変えるときは両方を直す（docs/guides/formal-verification.md）
 */
export function decidePageAccess({ pathname, isLoggedIn, hasApiToken }: PageAccessInput): PageAccessDecision {
  // slack-app 専用の Internal API。セッションではなく共有シークレットで認証するため、
  // ログイン画面へリダイレクトせずに通す。検証は各 API の withInternalAuth が行う
  if (pathname.startsWith('/api/internal/')) return 'pass'

  // CLI のログイン・更新・ログアウト。使えるアクセストークンがない状態で呼ぶため、コードか
  // リフレッシュトークンを各 API が検証する
  if (CLI_AUTH_PATHS.includes(pathname)) return 'pass'

  // API トークン（CLI）のリクエストはセッションを持たないため、ログイン画面へリダイレクトせずに通す。
  // トークンの検証は各 API の withAuth が行う
  if (pathname.startsWith('/api/') && hasApiToken) return 'pass'

  if (isLoggedIn) return pathname === '/login' ? 'redirect_from_login' : 'pass'

  // API は、ログイン画面へ送らずに断る。画面の fetch はリダイレクトを追うため、ログイン画面（200）が返ると、
  // 画面は保存できたと受け取ってしまう（docs/adr/042-session-absolute-lifetime.md）
  if (pathname.startsWith('/api/')) return 'unauthorized'

  // 前方一致だけで判定すると、/docs-internal のような別の画面まで公開してしまう
  const isPublic = PUBLIC_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`))
  return isPublic ? 'pass' : 'redirect_to_login'
}
