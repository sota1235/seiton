import { describeError } from '@seiton/shared/describe-error'

/**
 * Slack ハンドラの失敗をユーザーに伝えるためのユーティリティ。
 *
 * Slack の 3 秒ルールに従い各ハンドラは先に ack() を返すため、
 * その後に例外が出ても Slack 側には何も返らない。try/catch が無いと
 * 「ボタンを押したが何も起きない」状態になり、ユーザーからは
 * 成功したのか失敗したのかすら区別できない。
 */

/** DM を送るのに必要な最小限のクライアント（テストからも差し替えやすいように絞る） */
export type MessagePoster = {
  chat: {
    postMessage: (args: { channel: string; text: string }) => Promise<unknown>
  }
}

const ERROR_MESSAGE =
  '⚠️ 処理に失敗しました。時間をおいて再度お試しください。解消しない場合は管理者にお問い合わせください。'

/**
 * ハンドラ内で発生したエラーをログに出し、発火ユーザーに DM で通知する。
 *
 * 通知自体が失敗しても呼び出し元には伝播させない（ログのみ）。
 * ここで throw すると unhandled rejection になり、元のエラーも埋もれるため。
 */
export async function notifyHandlerError(params: {
  client: MessagePoster
  slackUserId: string
  context: string
  error: unknown
}): Promise<void> {
  const { client, slackUserId, context, error } = params
  console.error(`[slack-app] ${context} failed:`, describeError(error))

  try {
    await client.chat.postMessage({ channel: slackUserId, text: ERROR_MESSAGE })
  } catch (notifyError) {
    console.error(`[slack-app] ${context}: failed to notify user ${slackUserId}:`, describeError(notifyError))
  }
}
