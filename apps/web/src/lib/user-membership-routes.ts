import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { Resource, Action } from '@seiton/shared'
import type { HumanActor } from '@seiton/db'
import { withAuth } from './api-auth'
import { idSchema, userIdSchema } from './schemas'

/** 追加・削除の対象（Credential / Location / チーム）とユーザー、操作者 */
export type MembershipChange = {
  targetId: string
  userId: string
  organizationId: string
  actor: HumanActor
}

export type UserMembershipRouteConfig = {
  /** パスパラメータ名（例: credentialId / nhiId / teamId） */
  paramKey: string
  permission: readonly [Resource, Action]
  /** API トークンからの呼び出しを拒否する（withAuth の sessionOnly） */
  sessionOnly?: boolean
  /** サービス層の例外を HTTP レスポンスに変換する */
  mapError: (err: unknown) => NextResponse | null
  /** POST のレスポンスで追加した行を入れるキー（例: admin / member） */
  createdKey: string
  add: (change: MembershipChange) => Promise<unknown>
  remove: (change: MembershipChange) => Promise<unknown>
}

const membershipBodySchema = z.object({ userId: userIdSchema })

/**
 * 「リソースにユーザーを追加・削除する」API（管理者・チームメンバー）の POST / DELETE を作る。
 * いずれも body の userId を対象に、POST は追加した行を 201 で、DELETE は success を返す。
 */
export function createUserMembershipRoutes(config: UserMembershipRouteConfig) {
  const options = {
    permission: config.permission,
    sessionOnly: config.sessionOnly ?? false,
    params: z.object({ [config.paramKey]: idSchema }),
    body: membershipBodySchema,
    mapError: config.mapError,
  }

  const toChange = (input: {
    organizationId: string
    actor: HumanActor
    params: Record<string, string>
    body: { userId: string }
  }): MembershipChange => ({
    // params は paramKey をキーにしたスキーマで検証済み
    targetId: input.params[config.paramKey]!,
    userId: input.body.userId,
    organizationId: input.organizationId,
    actor: input.actor,
  })

  return {
    POST: withAuth(options, async (input) => {
      const created = await config.add(toChange(input))
      return NextResponse.json({ [config.createdKey]: created }, { status: 201 })
    }),
    DELETE: withAuth(options, async (input) => {
      await config.remove(toChange(input))
      return NextResponse.json({ success: true })
    }),
  }
}
