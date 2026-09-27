/**
 * 監査ログの「誰が・どの経路で」を表す判別共用体。
 *
 * サービス関数はこれを 1 引数（`actor`）で受け取り、`createAuditLog` に渡す。
 * 経路の種別を決めるのは入口（web の `withAuth`、Slack からの Internal API の Route Handler、
 * スキャナ等のシステム処理）だけで、それ以外の Route Handler が `'user'` を決め打ちしない。
 *
 * - `user`:       Web UI（セッション Cookie）からの操作
 * - `api_token`:  CLI 等が Personal Access Token で行った操作。`actorId` はユーザー ID のまま、
 *                 どのトークン経由かを `apiTokenId` で持つ（CLI 仕様 docs/spec-cli.md §7.4。
 *                 同ファイルは CLI ブランチで追加予定）
 * - `slack_user`: Slack App 経由。Slack ユーザーを users に解決できなければ null
 * - `system`:     スキャナ・起動時同期などの自動処理
 */
export type Actor =
  | { actorType: 'user'; actorId: string }
  | { actorType: 'api_token'; actorId: string; apiTokenId: string }
  | { actorType: 'slack_user'; actorId: string | null }
  | { actorType: 'system'; actorId: null }

export type ActorType = Actor['actorType']

/** 人間が直接操作した Actor（承認者などユーザー ID を残す判断に使う） */
export type HumanActor = Extract<Actor, { actorType: 'user' | 'api_token' }>

/** システム処理以外の Actor（人間、または Slack 経由） */
export type NonSystemActor = Exclude<Actor, { actorType: 'system' }>

/** Slack 経由以外の Actor（人間、またはシステム処理） */
export type NonSlackActor = Exclude<Actor, { actorType: 'slack_user' }>

/** スキャナ・起動時同期などが使う固定の Actor */
export const SYSTEM_ACTOR = { actorType: 'system', actorId: null } as const satisfies Actor

export function isHumanActor(actor: Actor): actor is HumanActor {
  return actor.actorType === 'user' || actor.actorType === 'api_token'
}

export class InvalidActorError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidActorError'
  }
}

/**
 * 監査ログの書き込み層で Actor の整合性を検査する。
 * 型で表現している制約を、`as` で型を誤魔化された場合にも実行時に担保する。
 * 監査ログはトークン ID の欠落・混入を後から修正できないため、書き込み前に落とす
 */
export function assertValidActor(actor: Actor): void {
  const { actorType } = actor
  const apiTokenId = 'apiTokenId' in actor ? actor.apiTokenId : undefined

  switch (actorType) {
    case 'api_token':
      if (!apiTokenId) {
        throw new InvalidActorError('api_token actor requires apiTokenId')
      }
      if (!actor.actorId) {
        throw new InvalidActorError('api_token actor requires actorId (user id)')
      }
      return
    case 'user':
      if (!actor.actorId) {
        throw new InvalidActorError('user actor requires actorId')
      }
      break
    case 'system':
      if (actor.actorId !== null) {
        throw new InvalidActorError('system actor must not have actorId')
      }
      break
    case 'slack_user':
      // Slack ユーザーを users に解決できなければ null。空文字は「解決できた」とも「できなかった」とも読めないので落とす
      if (actor.actorId === '') {
        throw new InvalidActorError('slack_user actor requires actorId to be a user id or null')
      }
      break
    default: {
      const unknown: never = actorType
      throw new InvalidActorError(`unknown actorType: ${String(unknown)}`)
    }
  }

  if (apiTokenId !== undefined) {
    throw new InvalidActorError(`${actorType} actor must not have apiTokenId`)
  }
}
