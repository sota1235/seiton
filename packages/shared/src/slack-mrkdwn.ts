/**
 * Slack の mrkdwn に、外部由来の文字列を埋め込むためのエスケープ。
 *
 * Slack は `<...>` を制御シーケンスとして解釈する（`<!channel>` の一斉メンション、
 * `<@U123>` のメンション、`<https://example.com|表示名>` の表示名付きリンク）。
 * シークレット名・パス・サービス名は外部サービスや利用者の入力から来る値なので、
 * そのまま埋め込むと、bot の発言として偽装リンクやメンションを出せてしまう。
 *
 * 置き換えるのは Slack が定める 3 文字（& < >）だけ。`*` や `_` の装飾は
 * 見た目が変わるだけで、エスケープの手段も用意されていないため対象にしない。
 */
export function escapeSlackMrkdwn(text: string): string {
  // & を最初に置き換える（後に回すと &lt; の & まで置き換えてしまう）
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * 外部由来の文字列を mrkdwn のインラインコード（`...`）として表示する。
 *
 * バッククォートはコードの範囲を閉じ、後続の文字列を装飾として解釈させてしまう。
 * Slack にはバッククォート自体のエスケープが無いため、アポストロフィに置き換える。
 * 改行もインラインコードを途中で終わらせるため、空白に置き換える。
 */
export function slackInlineCode(text: string): string {
  const singleLine = text.replace(/[\r\n]+/g, ' ').replace(/`/g, "'")
  return `\`${escapeSlackMrkdwn(singleLine)}\``
}
