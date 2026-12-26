import { and, eq, inArray } from 'drizzle-orm'
import { apiTokens, db } from '@seiton/db'

/**
 * 監査ログに、操作に使われた API トークンの名前（`apiTokenName`）を付けて返す。
 * 履歴は組織の全メンバーが見られるため、トークンの ID はレスポンスに含めず名前に置き換える
 */
export async function withApiTokenNames<T extends { apiTokenId?: string | null }>(
  organizationId: string,
  logs: T[],
): Promise<(Omit<T, 'apiTokenId'> & { apiTokenName: string | null })[]> {
  const tokenIds = [...new Set(logs.flatMap((log) => (log.apiTokenId ? [log.apiTokenId] : [])))]
  const names = new Map<string, string>()
  if (tokenIds.length > 0) {
    const tokens = await db.query.apiTokens.findMany({
      columns: { id: true, name: true },
      where: and(eq(apiTokens.organizationId, organizationId), inArray(apiTokens.id, tokenIds)),
    })
    for (const token of tokens) names.set(token.id, token.name)
  }

  return logs.map(({ apiTokenId, ...log }) => ({
    ...log,
    apiTokenName: apiTokenId ? (names.get(apiTokenId) ?? null) : null,
  }))
}
