/**
 * 文章に紛れたキーの値を見つける。値と分かる形だけを対象にし、説明文を誤って拒否しない。
 * AWS のアクセスキー ID（AKIA...）は公開の識別子で、メモに書くことがあるため含めない
 */
const SECRET_PATTERNS = [
  /(?<![A-Za-z0-9])seiton_(?:pat|at|rt)_[\w-]{20,}/g,
  // OpenAI・Anthropic など。`sk-learn` のような単語のつながりは、英数字が長く続かないので当たらない
  /(?<![A-Za-z0-9])sk-[\w-]*[A-Za-z0-9]{16}/g,
  /(?<![A-Za-z0-9])[sr]k_live_[A-Za-z0-9]{16}/g,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20}/g,
  /(?<![A-Za-z0-9])github_pat_\w{20}/g,
  /(?<![A-Za-z0-9])glpat-[\w-]{20}/g,
  /(?<![A-Za-z0-9])xox[a-z]-[\w-]{20}/g,
  /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{30}/g,
  /(?<![A-Za-z0-9])AIza[\w-]{35}/g,
  /(?<![A-Za-z0-9])ops_eyJ[\w-]{20}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
]

/** 手順書に書く `ghp_xxxxxxxxxxxxxxxxxxxx` のような伏せ字。値ではないので拒否しない */
const PLACEHOLDER = /x{8}/i

/** 文字列に、キーやトークンの値とみられる部分があるか */
export function containsSecretValue(text: string): boolean {
  return SECRET_PATTERNS.some((pattern) => {
    for (const [match] of text.matchAll(pattern)) {
      if (!PLACEHOLDER.test(match)) return true
    }
    return false
  })
}
