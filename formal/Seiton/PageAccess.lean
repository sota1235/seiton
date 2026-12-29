/-
ログインしていない人のリクエストを通すかの判定。
本物は apps/web/src/lib/page-access.ts。

本物は文字列の前方一致で判定するが、ここではパスを `/` で区切って判定する。
書き方を変えておくと、同じ勘違いを両方に書き写しにくい。
-/
namespace Seiton.PageAccess

structure Request where
  /-- クエリを含まないパス。必ず `/` で始まる -/
  pathname : String
  isLoggedIn : Bool
  /-- API トークンの形をしたヘッダがある。無効なトークンでも true になる -/
  hasApiToken : Bool

inductive Decision where
  | pass | redirectToLogin | redirectFromLogin
  /-- ログイン画面へ送らずに、401 で断る -/
  | unauthorized

/-- `/docs/setup` を `["docs", "setup"]` に分ける -/
def segments (pathname : String) : List String :=
  (pathname.splitOn "/").drop 1

def decide (r : Request) : Decision :=
  match segments r.pathname with
  | "api" :: "internal" :: _ :: _ => .pass
  | ["api", "cli", "auth", "exchange"] => .pass
  | ["api", "cli", "auth", "refresh"] => .pass
  | ["api", "cli", "auth", "revoke"] => .pass
  | "api" :: _ :: _ => if r.isLoggedIn || r.hasApiToken then .pass else .unauthorized
  | ["login"] => if r.isLoggedIn then .redirectFromLogin else .pass
  | "login" :: _ => .pass
  | "docs" :: _ => .pass
  | _ => if r.isLoggedIn then .pass else .redirectToLogin

/-- 未ログインでは、`/login`・`/docs`・`/api` 以外のどのパスも、必ずログイン画面へ送る。
API トークンのヘッダを付けても変わらない -/
theorem visitor_cannot_open_pages (r : Request)
    (visitor : r.isLoggedIn = false)
    (notLogin : (segments r.pathname).head? ≠ some "login")
    (notDocs : (segments r.pathname).head? ≠ some "docs")
    (notApi : (segments r.pathname).head? ≠ some "api") :
    decide r = .redirectToLogin := by
  unfold decide
  split <;> simp_all

/-- 未ログインで API トークンのヘッダもなければ、通る API は
slack-app 用の `/api/internal/` と CLI のログイン・更新・ログアウトだけ -/
theorem visitor_api_without_token (r : Request) (rest : List String)
    (visitor : r.isLoggedIn = false) (noToken : r.hasApiToken = false)
    (api : segments r.pathname = "api" :: rest)
    (passed : decide r = .pass) :
    rest.head? = some "internal" ∨ rest = ["cli", "auth", "exchange"] ∨
      rest = ["cli", "auth", "refresh"] ∨ rest = ["cli", "auth", "revoke"] := by
  unfold decide at passed
  split at passed <;> grind

/-- API は、リダイレクトで答えない。通すか、401 で断るかのどちらかになる。
画面の fetch はリダイレクトを追うため、ログイン画面（200）が返ると、画面は保存できたと受け取ってしまう -/
theorem api_never_redirects (r : Request) (first : String) (rest : List String)
    (api : segments r.pathname = "api" :: first :: rest) :
    decide r = .pass ∨ decide r = .unauthorized := by
  unfold decide
  split <;> grind

end Seiton.PageAccess
