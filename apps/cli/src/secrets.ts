import { usageError } from './errors'

/**
 * 文章に紛れたキーの値を見つける。値と分かる形だけを対象にし、説明文を誤って拒否しない。
 * AWS のアクセスキー ID（AKIA...）は公開の識別子で、メモに書くことがあるため含めない
 */
const SECRET_PATTERNS = [
  /(?<![A-Za-z0-9])seiton_pat_[\w-]{20,}/,
  // OpenAI・Anthropic など。`sk-learn` のような単語のつながりは、英数字が長く続かないので当たらない
  /(?<![A-Za-z0-9])sk-[\w-]*[A-Za-z0-9]{16}/,
  /(?<![A-Za-z0-9])[sr]k_live_[A-Za-z0-9]{16}/,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20}/,
  /(?<![A-Za-z0-9])github_pat_\w{20}/,
  /(?<![A-Za-z0-9])glpat-[\w-]{20}/,
  /(?<![A-Za-z0-9])xox[a-z]-[\w-]{20}/,
  /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{30}/,
  /(?<![A-Za-z0-9])AIza[\w-]{35}/,
  /(?<![A-Za-z0-9])ops_eyJ[\w-]{20}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
]

/** API に送る前に、値がキーそのものを含んでいれば拒否する。エラーには値を含めない */
export function assertNoSecret(name: string, value: string): void {
  if (!SECRET_PATTERNS.some((pattern) => pattern.test(value))) return
  throw usageError(
    `${name} contains what looks like a secret, so nothing was sent. seiton must not store secrets: remove the value and refer to the key by its last 4 characters. If the value was exposed, rotate the key.`,
  )
}
