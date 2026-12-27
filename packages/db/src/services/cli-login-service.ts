import { and, eq, isNull } from 'drizzle-orm'
import { CLI_ACCESS_TOKEN_PREFIX, CLI_REFRESH_TOKEN_PREFIX, type ApiTokenErrorCode } from '@seiton/shared'
import { db } from '../index'
import { apiTokens } from '../schema/api-tokens'
import { users } from '../schema/users'
import {
  hashToken,
  insertApiToken,
  markRevoked,
  randomTokenPart,
  type CreateApiTokenParams,
  type Tx,
} from './api-token-service'

/**
 * CLI のブラウザログイン（docs/specs/spec-cli.md §5.6）。
 * リフレッシュトークンは「ログイン中ずっと変わらない部分（family）」と「更新のたびに変わる部分（secret）」からなる。
 * family が正しいのに secret が今のものでなければ、使用済みの値が使われたと分かる
 */

const ACCESS_TOKEN_LIFETIME_MS = 60 * 60 * 1000
/** 使わないまま過ぎるとログインが切れるまでの長さ */
const IDLE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
/** 更新のレスポンスが届かなかった CLI が、1 つ前のリフレッシュトークンでやり直せる長さ */
const RETRY_WINDOW_MS = 2 * 60 * 1000

const REFRESH_TOKEN_PATTERN = new RegExp(`^${CLI_REFRESH_TOKEN_PREFIX}([A-Za-z0-9_-]{43})([A-Za-z0-9_-]{43})$`)

function parseRefreshToken(value: string): { family: string; secret: string } | null {
  const match = REFRESH_TOKEN_PATTERN.exec(value)
  return match ? { family: match[1]!, secret: match[2]! } : null
}

const earlier = (a: number, b: Date) => new Date(Math.min(a, b.getTime()))

/** アクセストークンの期限は、CLI の時計がずれていても使えるよう残り秒数で返す */
function issuedTokens(family: string, now: Date, maxExpiresAt: Date) {
  const secret = randomTokenPart()
  const accessToken = `${CLI_ACCESS_TOKEN_PREFIX}${randomTokenPart()}`
  const accessExpiresAt = earlier(now.getTime() + ACCESS_TOKEN_LIFETIME_MS, maxExpiresAt)
  return {
    accessExpiresAt,
    refreshSecretHash: hashToken(secret),
    expiresAt: earlier(now.getTime() + IDLE_LIFETIME_MS, maxExpiresAt),
    values: {
      accessToken,
      expiresIn: Math.floor((accessExpiresAt.getTime() - now.getTime()) / 1000),
      refreshToken: `${CLI_REFRESH_TOKEN_PREFIX}${family}${secret}`,
    },
  }
}

/** トランザクションの中でログインを作る。値を返すのはこの 1 回だけで、DB にはハッシュしか残さない */
export async function issueCliLogin(tx: Tx, params: CreateApiTokenParams) {
  const now = new Date()
  const maxExpiresAt = new Date(now.getTime() + params.expiresInDays * DAY_MS)
  const family = randomTokenPart()
  const { accessExpiresAt, refreshSecretHash, expiresAt, values } = issuedTokens(family, now, maxExpiresAt)

  const token = await insertApiToken(tx, params, {
    kind: 'cli',
    value: values.accessToken,
    now,
    expiresAt,
    login: { accessExpiresAt, maxExpiresAt, refreshFamilyHash: hashToken(family), refreshSecretHash },
  })
  return { token: { id: token.id, name: token.name, scope: token.scope, expiresAt }, ...values }
}

/** リフレッシュトークンに対応するログインを、行をロックして取り出す */
async function lockLogin(tx: Tx, family: string) {
  const [row] = await tx
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.refreshFamilyHash, hashToken(family)))
    .for('update')
  return row
}

/**
 * 誰でも呼べる API から使うため、でたらめな値ではトランザクションも行ロックも取らずに弾く。
 * 組織はトークンから決まるため、organization_id では絞れない（refresh_family_hash は全体で一意）
 */
async function loginExists(family: string): Promise<boolean> {
  const row = await db.query.apiTokens.findFirst({
    where: eq(apiTokens.refreshFamilyHash, hashToken(family)),
    columns: { id: true },
  })
  return row !== undefined
}

export type RefreshCliLoginResult =
  | { ok: true; login: Awaited<ReturnType<typeof issueCliLogin>> }
  | { ok: false; code: Extract<ApiTokenErrorCode, 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_REVOKED' | 'TOKEN_REUSED'> }

/**
 * リフレッシュトークンを、新しいアクセストークンとリフレッシュトークンに引き換える。古い値はどちらも使えなくなる。
 * 使用済みの値が使われたら、盗まれた疑いがあるためログインごと失効する
 */
export async function refreshCliLogin(refreshToken: string): Promise<RefreshCliLoginResult> {
  const parsed = parseRefreshToken(refreshToken)
  if (!parsed || !(await loginExists(parsed.family))) return { ok: false, code: 'TOKEN_INVALID' }

  // 失効を取り消さないよう、拒否するときも例外を投げずに結果を返してコミットする
  return db.transaction(async (tx): Promise<RefreshCliLoginResult> => {
    const row = await lockLogin(tx, parsed.family)
    if (!row?.maxExpiresAt) return { ok: false, code: 'TOKEN_INVALID' }
    if (row.revokedAt) {
      return { ok: false, code: row.revokedReason === 'refresh_token_reuse' ? 'TOKEN_REUSED' : 'TOKEN_REVOKED' }
    }

    const now = new Date()
    const secretHash = hashToken(parsed.secret)
    const isRetry =
      secretHash === row.previousRefreshSecretHash &&
      row.refreshedAt !== null &&
      now.getTime() - row.refreshedAt.getTime() < RETRY_WINDOW_MS
    if (secretHash !== row.refreshSecretHash && !isRetry) {
      await markRevoked(tx, row, { actorType: 'system', actorId: null }, 'refresh_token_reuse')
      return { ok: false, code: 'TOKEN_REUSED' }
    }
    if (row.expiresAt.getTime() <= now.getTime()) return { ok: false, code: 'TOKEN_EXPIRED' }

    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, row.userId), eq(users.organizationId, row.organizationId), isNull(users.removedAt)))
    if (!user) return { ok: false, code: 'TOKEN_INVALID' }

    const { accessExpiresAt, refreshSecretHash, expiresAt, values } = issuedTokens(parsed.family, now, row.maxExpiresAt)
    await tx
      .update(apiTokens)
      .set({
        tokenHash: hashToken(values.accessToken),
        identifierHint: values.accessToken.slice(-4),
        accessExpiresAt,
        refreshSecretHash,
        expiresAt,
        updatedAt: now,
        // やり直しでは、猶予が延び続けないよう最初の更新の記録を残す
        ...(isRetry ? {} : { previousRefreshSecretHash: secretHash, refreshedAt: now }),
      })
      .where(eq(apiTokens.id, row.id))
    return { ok: true, login: { token: { id: row.id, name: row.name, scope: row.scope, expiresAt }, ...values } }
  })
}

/**
 * CLI のログアウトと再ログインで、使わなくなったログインを失効する。
 * 更新のレスポンスが届かず古い値しか持っていなくても失効できるよう、secret は確かめない。
 * すでに使えないログインなら何もしない
 */
export async function revokeCliLogin(refreshToken: string): Promise<void> {
  const parsed = parseRefreshToken(refreshToken)
  if (!parsed || !(await loginExists(parsed.family))) return

  await db.transaction(async (tx) => {
    const row = await lockLogin(tx, parsed.family)
    if (!row || row.revokedAt) return
    await markRevoked(tx, row, { actorType: 'api_token', actorId: row.userId, apiTokenId: row.id })
  })
}
