import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, eq, lt } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { cliAuthCodes } from '../schema/cli-auth-codes'
import { assertCanIssueApiToken, type CreateApiTokenParams } from './api-token-service'
import { issueCliLogin } from './cli-login-service'

/** 承認してから CLI がコードを交換するまでの猶予 */
const CODE_LIFETIME_MS = 10 * 60 * 1000
/** 期限が切れてから掃除するまでの猶予。交換中（行ロック中）のコードを消しに行ってデッドロックするのを避ける */
const CLEANUP_MARGIN_MS = 60 * 1000

/** コードが使えない（存在しない・期限切れ・使用済み・code_verifier 不一致）。理由は区別しない */
export class CliAuthCodeError extends Error {
  constructor() {
    super('ログイン用のコードが無効か、期限が切れています。もう一度ログインしてください')
    this.name = 'CliAuthCodeError'
  }
}

export type CreateCliAuthCodeParams = CreateApiTokenParams & {
  /** PKCE（S256）の code_challenge */
  codeChallenge: string
}

/**
 * CLI のログインを承認し、一度きりのコードを発行する。
 * この時点ではトークンを作らない（値を保存せずに CLI へ渡せるのは交換時だけのため）
 */
export async function createCliAuthCode(params: CreateCliAuthCodeParams): Promise<string> {
  const { organizationId, name, scope, expiresInDays, actor, codeChallenge } = params
  const code = randomBytes(32).toString('base64url')
  const now = new Date()

  await db.transaction(async (tx) => {
    // 上限に達していることは、CLI に戻る前に承認画面で伝える
    await assertCanIssueApiToken(tx, organizationId, actor.actorId)

    // 期限切れのコードが溜まらないよう、本人の分をここで掃除する
    await tx
      .delete(cliAuthCodes)
      .where(
        and(
          eq(cliAuthCodes.organizationId, organizationId),
          eq(cliAuthCodes.userId, actor.actorId),
          lt(cliAuthCodes.expiresAt, new Date(now.getTime() - CLEANUP_MARGIN_MS)),
        ),
      )
    await tx.insert(cliAuthCodes).values({
      id: createId(),
      organizationId,
      userId: actor.actorId,
      codeHash: createHash('sha256').update(code).digest('hex'),
      codeChallenge,
      tokenName: name,
      tokenScope: scope,
      tokenExpiresInDays: expiresInDays,
      expiresAt: new Date(now.getTime() + CODE_LIFETIME_MS),
      createdAt: now,
    })
  })

  return code
}

function matchesChallenge(codeVerifier: string, codeChallenge: string): boolean {
  const actual = createHash('sha256').update(codeVerifier).digest()
  const expected = Buffer.from(codeChallenge, 'base64url')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/**
 * コードを、アクセストークンとリフレッシュトークンに交換する。コードの消費とトークンの作成は同じトランザクションで行い、
 * 同じコードの同時交換は行ロックで直列化する
 */
export async function exchangeCliAuthCode(params: { code: string; codeVerifier: string }) {
  const codeHash = createHash('sha256').update(params.code).digest('hex')

  // 組織はコードから決まるため、この検索は organization_id で絞れない（code_hash は全体で一意）。
  // 誰でも呼べる API のため、でたらめなコードではトランザクションも行ロックも取らずに弾く
  const found = await db.query.cliAuthCodes.findFirst({
    where: eq(cliAuthCodes.codeHash, codeHash),
    columns: { id: true },
  })
  if (!found) throw new CliAuthCodeError()

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(cliAuthCodes)
      .where(eq(cliAuthCodes.codeHash, codeHash))
      .for('update')

    const now = new Date()
    if (
      !row ||
      row.consumedAt ||
      row.expiresAt.getTime() <= now.getTime() ||
      !matchesChallenge(params.codeVerifier, row.codeChallenge)
    ) {
      throw new CliAuthCodeError()
    }

    await tx.update(cliAuthCodes).set({ consumedAt: now }).where(eq(cliAuthCodes.id, row.id))

    return issueCliLogin(tx, {
      organizationId: row.organizationId,
      name: row.tokenName,
      scope: row.tokenScope,
      expiresInDays: row.tokenExpiresInDays,
      actor: { actorType: 'user', actorId: row.userId },
    })
  })
}
