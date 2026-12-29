/**
 * すべてのレスポンスに付けるセキュリティ関連のヘッダー。
 * next.config.ts の headers() から使う（ページ・API・静的ファイル・リダイレクトのすべてに付く）。
 *
 * このアプリは外部のスクリプト・スタイル・フォント・画像・iframe を読み込まないため、
 * 読み込み元は自分自身（'self'）に限定できる。外部のリソースを使う機能を足すときは、
 * ここで読み込み元を明示的に許可すること（許可しないとブラウザが黙って遮断する）。
 * 選んだ理由と採用しなかった案は docs/adr/041-security-response-headers.md
 */

export type ResponseHeader = { key: string; value: string }

export type SecurityHeaderOptions = {
  /** next dev で動いているか。開発時だけ必要な緩和（eval）を入れるために使う */
  isDevelopment: boolean
}

/**
 * Google のサインイン画面。ログインボタンは Server Action のフォームで、JavaScript の読み込み前に
 * 押すとブラウザ標準のフォーム送信になり、応答が Google へのリダイレクトになる。
 * form-action はリダイレクト先にも適用されるため、許可しておかないとサインインできない
 */
const GOOGLE_SIGN_IN_ORIGIN = 'https://accounts.google.com'

export function contentSecurityPolicy({ isDevelopment }: SecurityHeaderOptions): string {
  const directives: Array<[name: string, sources: string[]]> = [
    ['default-src', ["'self'"]],
    // 'unsafe-inline': Next.js はページのデータ（RSC ペイロード）をインラインスクリプトで埋め込む。
    // これを外すには nonce が必要で、nonce はリクエストごとに変わるため全ページを動的に
    // 描画しなければならない（/docs は静的に生成している）。そのためインラインスクリプトの
    // 実行は防げないが、外部のスクリプトの読み込みと、下の各ディレクティブの制限は効く。
    // 'unsafe-eval': 開発時の React（Fast Refresh・エラー表示）が eval を使う。本番では許可しない
    ['script-src', ["'self'", "'unsafe-inline'", ...(isDevelopment ? ["'unsafe-eval'"] : [])]],
    // サーバーが描画した HTML の style 属性（位置の指定など）に必要
    ['style-src', ["'self'", "'unsafe-inline'"]],
    // data: は CSS に埋め込まれたアイコン用
    ['img-src', ["'self'", 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'"]],
    ['object-src', ["'none'"]],
    // <base> を差し込まれて相対 URL の向き先を変えられるのを防ぐ
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'", GOOGLE_SIGN_IN_ORIGIN]],
    // 画面を他サイトの iframe に埋め込んで押させる攻撃（クリックジャッキング）を防ぐ
    ['frame-ancestors', ["'none'"]],
  ]
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ')
}

export function securityHeaders(options: SecurityHeaderOptions): ResponseHeader[] {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    // frame-ancestors に対応していない古いブラウザ向け
    { key: 'X-Frame-Options', value: 'DENY' },
    // 応答の種類をブラウザに推測させない
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // 外部のリンク先に、ID を含むパスを渡さない
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // 以後 1 年間は HTTPS でだけ接続させる。ブラウザは HTTP の応答に付いたこのヘッダーを
    // 無視するため、ローカル開発（http://localhost）には影響しない。
    // includeSubDomains は付けない: 配信するホストのサブドメインすべてに HTTPS を強制するため、
    // どのドメインで配信するかを知らないアプリ側では決められない
    { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
    // 使っていないブラウザ機能を、読み込んだスクリプトから使えないようにする
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ]
}
