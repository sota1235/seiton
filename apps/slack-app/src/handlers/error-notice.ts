import { describeError } from '@seiton/shared/describe-error'
import { WebApiError } from '../client/web-api'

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

export const ALREADY_LINKED_MESSAGE = 'ℹ️ このシークレットの情報は、すでに seiton に登録されています。回答は不要です。'

/** 利用者が自分で対処できるエラーの案内。web の Internal API が返す code で引く */
const MESSAGES_BY_CODE: Record<string, string> = {
  NOT_A_MEMBER:
    '⚠️ seiton のメンバーではないため、操作できません。Slack と同じメールアドレスで seiton に参加しているか確かめてください。',
  TARGET_NOT_A_MEMBER:
    '⚠️ 選んだ人は、あなたと同じ組織の seiton のメンバーではないため、転送できませんでした。ほかの人を選んでください。',
  TOO_MANY_REQUESTS: '⚠️ 1 時間に依頼できるのは 30 件までです。時間をおいてやり直してください。',
  REQUEST_NOT_CURRENT: 'ℹ️ この依頼は、すでにほかの人に引き継がれたか、回答済みです。',
  ALREADY_LINKED: ALREADY_LINKED_MESSAGE,
  LOCATION_NOT_FOUND: '⚠️ 対象のシークレットが見つかりません。すでに削除されたか、別の組織のものです。',
}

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

  const code = error instanceof WebApiError ? error.code : null
  const text = (code && MESSAGES_BY_CODE[code]) || ERROR_MESSAGE

  try {
    await client.chat.postMessage({ channel: slackUserId, text })
  } catch (notifyError) {
    console.error(`[slack-app] ${context}: failed to notify user ${slackUserId}:`, describeError(notifyError))
  }
}
