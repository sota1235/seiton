import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import {
  API_TOKEN_MAX_ACTIVE_PER_USER,
  API_TOKEN_PREFIX,
  isBearerTokenFormat,
  type ApiTokenKind,
  type ApiTokenRevokedReason,
  type ApiTokenScope,
  type UserRole,
} from '@seiton/shared'
import { db } from '../index'
import { apiTokens } from '../schema/api-tokens'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import type { Actor, HumanActor } from '../actor'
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

export function hashToken(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** プレフィックスの後ろに付ける乱数（32 バイト。base64url で 43 文字） */
export function randomTokenPart(): string {
  return randomBytes(32).toString('base64url')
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
  revokedReason: true,
  maxExpiresAt: true,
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

export type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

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
      `有効な API トークンと CLI のログインは、合わせて 1 人 ${API_TOKEN_MAX_ACTIVE_PER_USER} 個までです。使っていないトークンを失効してください`,
      'LIMIT_EXCEEDED',
    )
  }
}

/**
 * トランザクションの中で API トークンを発行する。
 * 値（`value`）を返すのはこの 1 回だけで、DB にはハッシュしか残さない
 */
export async function issueApiToken(tx: Tx, params: CreateApiTokenParams) {
  const value = `${API_TOKEN_PREFIX}${randomTokenPart()}`
  const now = new Date()
  const expiresAt = new Date(now.getTime() + params.expiresInDays * DAY_MS)
  return { token: await insertApiToken(tx, params, { kind: 'personal', value, now, expiresAt }), value }
}

type NewToken = {
  kind: ApiTokenKind
  value: string
  now: Date
  expiresAt: Date
  /** CLI のログインだけが持つ列 */
  login?: Pick<
    typeof apiTokens.$inferInsert,
    'accessExpiresAt' | 'maxExpiresAt' | 'refreshFamilyHash' | 'refreshSecretHash'
  >
}

/** 上限を確かめてから行を作り、監査ログを残す。値は受け取るが、保存するのはハッシュだけ */
export async function insertApiToken(
  tx: Tx,
  { organizationId, name, scope, actor }: Omit<CreateApiTokenParams, 'expiresInDays'>,
  { kind, value, now, expiresAt, login }: NewToken,
) {
  const userId = actor.actorId
  await assertCanIssueApiToken(tx, organizationId, userId)

  const token = {
    id: createId(),
    userId,
    name,
    identifierHint: value.slice(-4),
    scope,
    expiresAt,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: now,
  }
  await tx.insert(apiTokens).values({
    ...token,
    ...login,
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
        kind,
        name,
        scope,
        identifierHint: token.identifierHint,
        expiresAt: (login?.maxExpiresAt ?? expiresAt).toISOString(),
      },
    },
    tx,
  )

  return token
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
  const rows = await db.query.apiTokens.findMany({
    columns: PUBLIC_COLUMNS,
    where: and(
      eq(apiTokens.organizationId, organizationId),
      ...(userId ? [eq(apiTokens.userId, userId)] : []),
    ),
    with: { user: { columns: { id: true, name: true } } },
    orderBy: [desc(apiTokens.createdAt)],
  })
  return rows.map((row) => ({ ...row, kind: row.maxExpiresAt ? ('cli' as const) : ('personal' as const) }))
}

export type RevokeApiTokenParams = {
  tokenId: string
  organizationId: string
  requesterRole: UserRole
  actor: HumanActor
}

/**
 * API トークンを失効する。CLI のログインなら、アクセストークンとリフレッシュトークンの両方が使えなくなる。
 * admin は組織内の全トークン、member は自分のトークンだけを対象にできる。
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
    await markRevoked(tx, { ...existing, id: tokenId, organizationId }, actor)
  })
}

/** 行をロックして有効なことを確かめたあとに呼ぶ */
export async function markRevoked(
  tx: Tx,
  row: { id: string; organizationId: string; userId: string; name: string },
  actor: Actor,
  reason: ApiTokenRevokedReason | null = null,
): Promise<void> {
  const now = new Date()
  await tx
    .update(apiTokens)
    .set({ revokedAt: now, revokedReason: reason, updatedAt: now })
    .where(eq(apiTokens.id, row.id))

  await createAuditLog(
    {
      organizationId: row.organizationId,
      actor,
      action: AUDIT_ACTIONS.API_TOKEN_REVOKE,
      resourceType: RESOURCE_TYPES.API_TOKEN,
      resourceId: row.id,
      before: { name: row.name, userId: row.userId },
      after: { revokedAt: now.toISOString(), ...(reason ? { reason } : {}) },
    },
    tx,
  )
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
  if (!isBearerTokenFormat(value)) return { ok: false, code: 'TOKEN_INVALID' }

  // 組織はトークンから決まるため、ここだけは organization_id で絞れない（token_hash は全体で一意）
  const row = await db.query.apiTokens.findFirst({
    where: eq(apiTokens.tokenHash, hashToken(value)),
  })
  if (!row) return { ok: false, code: 'TOKEN_INVALID' }
  if (row.revokedAt) return { ok: false, code: 'TOKEN_REVOKED' }

  const now = Date.now()
  if ((row.accessExpiresAt ?? row.expiresAt).getTime() <= now) return { ok: false, code: 'TOKEN_EXPIRED' }

  // CLI のログインでは、更新後の最初の使用を記録して、古いリフレッシュトークンでのやり直しを締め切る
  if (row.refreshSalt || !row.lastUsedAt || now - row.lastUsedAt.getTime() >= LAST_USED_UPDATE_INTERVAL_MS) {
    // 最終使用日時は目安の情報なので、更新に失敗してもリクエストは通す
    try {
      await db
        .update(apiTokens)
        .set({ lastUsedAt: new Date(now), ...(row.refreshSalt ? { refreshSalt: null } : {}) })
        // 検証している間に更新されていたら、次の更新のやり直しまで締め切らないよう何もしない
        .where(and(eq(apiTokens.id, row.id), eq(apiTokens.tokenHash, row.tokenHash)))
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
      expiresAt: row.maxExpiresAt ?? row.expiresAt,
    },
  }
}
