export type PageAccessInput = {
  /** クエリを含まないパス。必ず `/` で始まる */
  pathname: string
  isLoggedIn: boolean
  /** API トークンの形をしたヘッダがある。有効かどうかはここでは分からない */
  hasApiToken: boolean
}

export type PageAccessDecision = 'pass' | 'redirect_to_login' | 'redirect_from_login'

/**
 * ログインしていなくても開ける画面。配下のパスも含む。
 * `/docs` は、組織に入る前の人も読めるようにする（docs/specs/spec-user-docs.md §5.1）
 */
const PUBLIC_PAGES = ['/login', '/docs']

/**
 * リクエストを通すか、ログイン画面へ送るかを決める。proxy.ts がすべてのページと API の手前で呼ぶ。
 *
 * この判定は formal/Seiton/PageAccess.lean に同じものがあり、性質を証明している。
 * 変えるときは両方を直す（docs/guides/formal-verification.md）
 */
export function decidePageAccess({ pathname, isLoggedIn, hasApiToken }: PageAccessInput): PageAccessDecision {
  // slack-app 専用の Internal API。セッションではなく共有シークレットで認証するため、
  // ログイン画面へリダイレクトせずに通す。検証は各 API の withInternalAuth が行う
  if (pathname.startsWith('/api/internal/')) return 'pass'

  // CLI のブラウザログインの最後の手順。CLI はまだ認証手段を持たず、コードと PKCE で認証する
  if (pathname === '/api/cli/auth/exchange') return 'pass'

  // API トークン（CLI）のリクエストはセッションを持たないため、ログイン画面へリダイレクトせずに通す。
  // トークンの検証は各 API の withAuth が行う
  if (pathname.startsWith('/api/') && hasApiToken) return 'pass'

  if (isLoggedIn) return pathname === '/login' ? 'redirect_from_login' : 'pass'

  // 前方一致だけで判定すると、/docs-internal のような別の画面まで公開してしまう
  const isPublic = PUBLIC_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`))
  return isPublic ? 'pass' : 'redirect_to_login'
}
