import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import {
  API_TOKEN_MAX_ACTIVE_PER_USER,
  API_TOKEN_PREFIX,
  isApiTokenFormat,
  type ApiTokenScope,
  type UserRole,
} from '@seiton/shared'
import { db } from '../index'
import { apiTokens } from '../schema/api-tokens'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import type { HumanActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const DAY_MS = 24 * 60 * 60 * 1000
/** last_used_at の更新間隔。リクエストのたびに書き込まないよう間引く */
const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000

export class ApiTokenServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'LIMIT_EXCEEDED',
  ) {
    super(message)
    this.name = 'ApiTokenServiceError'
  }
}

function hashToken(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** ハッシュを含めずに返す列 */
const PUBLIC_COLUMNS = {
  id: true,
  userId: true,
  name: true,
  identifierHint: true,
  scope: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const

export type CreateApiTokenParams = {
  organizationId: string
  name: string
  scope: ApiTokenScope
  expiresInDays: number
  /** 発行する本人。トークンはこのユーザーとして動作する */
  actor: HumanActor
}

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

/**
 * ユーザーが組織に所属し、有効なトークンの上限に達していないことを確かめる。
 * 同時発行で上限を超えないよう、ユーザーの行をロックしてから数える
 */
export async function assertCanIssueApiToken(tx: Tx, organizationId: string, userId: string): Promise<void> {
  const [user] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.organizationId, organizationId), isNull(users.removedAt)))
    .for('update')
  if (!user) {
    throw new ApiTokenServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  const active = await tx
    .select({ id: apiTokens.id })
    .from(apiTokens)
    .where(
      and(
        eq(apiTokens.organizationId, organizationId),
        eq(apiTokens.userId, userId),
        isNull(apiTokens.revokedAt),
        gt(apiTokens.expiresAt, new Date()),
      ),
    )
  if (active.length >= API_TOKEN_MAX_ACTIVE_PER_USER) {
    throw new ApiTokenServiceError(
      `有効な API トークンは 1 人 ${API_TOKEN_MAX_ACTIVE_PER_USER} 個までです。使っていないトークンを失効してください`,
      'LIMIT_EXCEEDED',
    )
  }
}

/**
 * トランザクションの中で API トークンを発行する。
 * 値（`value`）を返すのはこの 1 回だけで、DB にはハッシュしか残さない
 */
export async function issueApiToken(tx: Tx, params: CreateApiTokenParams) {
  const { organizationId, name, scope, expiresInDays, actor } = params
  const userId = actor.actorId
  await assertCanIssueApiToken(tx, organizationId, userId)

  const value = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
  const now = new Date()

  const token = {
    id: createId(),
    userId,
    name,
    identifierHint: value.slice(-4),
    scope,
    expiresAt: new Date(now.getTime() + expiresInDays * DAY_MS),
    lastUsedAt: null,
    revokedAt: null,
    createdAt: now,
  }
  await tx.insert(apiTokens).values({
    ...token,
    organizationId,
    tokenHash: hashToken(value),
    updatedAt: now,
  })

  await createAuditLog(
    {
      organizationId,
      actor,
      action: AUDIT_ACTIONS.API_TOKEN_CREATE,
      resourceType: RESOURCE_TYPES.API_TOKEN,
      resourceId: token.id,
      after: {
        name,
        scope,
        identifierHint: token.identifierHint,
        expiresAt: token.expiresAt.toISOString(),
      },
    },
    tx,
  )

  return { token, value }
}

/** API トークンを発行する */
export async function createApiToken(params: CreateApiTokenParams) {
  return db.transaction((tx) => issueApiToken(tx, params))
}

export type ListApiTokensParams = {
  organizationId: string
  /** 指定するとそのユーザーのトークンだけを返す。省略すると組織内の全件 */
  userId?: string
}

/** API トークンの一覧（新しい順）。ハッシュは返さない */
export async function listApiTokens({ organizationId, userId }: ListApiTokensParams) {
  return db.query.apiTokens.findMany({
    columns: PUBLIC_COLUMNS,
    where: and(
      eq(apiTokens.organizationId, organizationId),
      ...(userId ? [eq(apiTokens.userId, userId)] : []),
    ),
    with: { user: { columns: { id: true, name: true } } },
    orderBy: [desc(apiTokens.createdAt)],
  })
}

export type RevokeApiTokenParams = {
  tokenId: string
  organizationId: string
  requesterRole: UserRole
  actor: HumanActor
}

/**
 * API トークンを失効する。admin は組織内の全トークン、member は自分のトークンだけを対象にできる。
 * 他人のトークンは、存在を知らせないよう NOT_FOUND にする。失効済みなら何もしない
 */
export async function revokeApiToken(params: RevokeApiTokenParams): Promise<void> {
  const { tokenId, organizationId, requesterRole, actor } = params

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ userId: apiTokens.userId, name: apiTokens.name, revokedAt: apiTokens.revokedAt })
      .from(apiTokens)
      .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.organizationId, organizationId)))
      .for('update')
    if (!existing || (requesterRole !== 'admin' && existing.userId !== actor.actorId)) {
      throw new ApiTokenServiceError('API トークンが見つかりません', 'NOT_FOUND')
    }
    if (existing.revokedAt) return

    const now = new Date()
    await tx
      .update(apiTokens)
      .set({ revokedAt: now, updatedAt: now })
      .where(eq(apiTokens.id, tokenId))

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.API_TOKEN_REVOKE,
        resourceType: RESOURCE_TYPES.API_TOKEN,
        resourceId: tokenId,
        before: { name: existing.name, userId: existing.userId },
        after: { revokedAt: now.toISOString() },
      },
      tx,
    )
  })
}

export type ApiTokenAuthResult =
  | {
      ok: true
      token: {
        id: string
        organizationId: string
        userId: string
        name: string
        scope: ApiTokenScope
        expiresAt: Date
      }
    }
  | { ok: false; code: 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_REVOKED' }

/** リクエストで受け取った API トークンの値を検証する */
export async function authenticateApiToken(value: string): Promise<ApiTokenAuthResult> {
  if (!isApiTokenFormat(value)) return { ok: false, code: 'TOKEN_INVALID' }

  // 組織はトークンから決まるため、ここだけは organization_id で絞れない（token_hash は全体で一意）
  const row = await db.query.apiTokens.findFirst({
    where: eq(apiTokens.tokenHash, hashToken(value)),
  })
  if (!row) return { ok: false, code: 'TOKEN_INVALID' }
  if (row.revokedAt) return { ok: false, code: 'TOKEN_REVOKED' }

  const now = Date.now()
  if (row.expiresAt.getTime() <= now) return { ok: false, code: 'TOKEN_EXPIRED' }

  if (!row.lastUsedAt || now - row.lastUsedAt.getTime() >= LAST_USED_UPDATE_INTERVAL_MS) {
    // 最終使用日時は目安の情報なので、更新に失敗してもリクエストは通す
    try {
      await db.update(apiTokens).set({ lastUsedAt: new Date(now) }).where(eq(apiTokens.id, row.id))
    } catch (err) {
      console.error('[api-token] Failed to update last_used_at', err)
    }
  }

  return {
    ok: true,
    token: {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      name: row.name,
      scope: row.scope,
      expiresAt: row.expiresAt,
    },
  }
}
