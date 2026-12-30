/**
 * 文章に紛れたキーの値を見つける。値と分かる形だけを対象にし、説明文を誤って拒否しない。
 * AWS のアクセスキー ID（AKIA...）は公開の識別子で、メモに書くことがあるため含めない
 */
const SECRET_PATTERNS = [
  /(?<![A-Za-z0-9])seiton_(?:pat|at|rt)_[\w-]{20,}/g,
  /(?<![A-Za-z0-9])[sr]k_live_[A-Za-z0-9]{16}/g,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20}/g,
  /(?<![A-Za-z0-9])github_pat_\w{20}/g,
  /(?<![A-Za-z0-9])glpat-[\w-]{20}/g,
  /(?<![A-Za-z0-9])xox[a-z]-[\w-]{20}/g,
  /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{30}/g,
  // Notion。secret_ は 2024 年 9 月より前に発行されたもの。一般的な語なので、実際の長さに近い連続だけを見る
  /(?<![A-Za-z0-9])ntn_[A-Za-z0-9]{30}/g,
  /(?<![A-Za-z0-9])secret_[A-Za-z0-9]{40}/g,
  /(?<![A-Za-z0-9])AIza[\w-]{35}/g,
  /(?<![A-Za-z0-9])ops_eyJ[\w-]{20}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
]

/** 手順書に書く `ghp_xxxxxxxxxxxxxxxxxxxx` のような伏せ字。値ではないので拒否しない */
const PLACEHOLDER = /x{8}/i

/**
 * `sk-` で始まる値（OpenAI・Anthropic など）とみられる部分。
 * `sk-learn` のような単語のつながりは、英数字が長く続かないので当たらない。
 *
 * `sk-[\w-]*[A-Za-z0-9]{16}` と同じものを返す。1 つの正規表現で書くと、`sk-` を繰り返した入力で
 * 処理時間が長さの 2 乗になり、サーバーが止まる。ひと続きの文字列ごとに、最初の `sk-` から 1 度だけ調べる
 */
function* findSkValues(text: string): Generator<string> {
  if (!text.includes('sk-')) return
  for (const [word] of text.matchAll(/[\w-]+/g)) {
    const start = word.search(/(?<![A-Za-z0-9])sk-/)
    if (start === -1) continue
    // 英数字が 16 文字以上続く最後の部分までが、値とみられる範囲。
    // 一致を配列にためると入力の何倍ものメモリを使うため、終わりの位置だけを持つ
    let end = -1
    for (const run of word.slice(start).matchAll(/[A-Za-z0-9]{16,}/g)) end = run.index + run[0].length
    if (end !== -1) yield word.slice(start, start + end)
  }
}

/** 文字列に、キーやトークンの値とみられる部分があるか */
export function containsSecretValue(text: string): boolean {
  const isValue = (match: string) => !PLACEHOLDER.test(match)
  for (const value of findSkValues(text)) {
    if (isValue(value)) return true
  }
  return SECRET_PATTERNS.some((pattern) => {
    for (const [match] of text.matchAll(pattern)) {
      if (isValue(match)) return true
    }
    return false
  })
}
