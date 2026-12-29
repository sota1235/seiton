import { NextResponse } from 'next/server'

/**
 * API トークンごとの回数制限（docs/specs/spec-cli.md §7.6、ADR 038）。
 * 残り回数は時間とともに少しずつ回復するため、使い切っても 1 秒ほど待てば次を呼べる
 */
const WINDOW_MS = 60_000

/** 1 分あたりの上限。一度に使える回数の上限でもある */
export const API_TOKEN_LIMITS = { all: 300, write: 120 } as const

type LimitKind = keyof typeof API_TOKEN_LIMITS
type Usage = { remaining: Record<LimitKind, number>; updatedAt: number; loggedAt: number | null }

// ルートごとに別のモジュールとして読み込まれても、同じ残り回数を見るよう globalThis に置く
const store = globalThis as typeof globalThis & { __seitonApiTokenUsage?: Map<string, Usage> }
const usages = (store.__seitonApiTokenUsage ??= new Map<string, Usage>())

function currentUsage(tokenId: string, now: number): Usage {
  const usage = usages.get(tokenId)
  if (usage) {
    const elapsed = Math.max(0, now - usage.updatedAt)
    for (const kind of ['all', 'write'] as const) {
      const limit = API_TOKEN_LIMITS[kind]
      usage.remaining[kind] = Math.min(limit, usage.remaining[kind] + (elapsed * limit) / WINDOW_MS)
    }
    usage.updatedAt = now
    return usage
  }

  // 1 分使われていなければ上限まで回復しているので、覚えておく必要がない
  for (const [id, { updatedAt }] of usages) {
    if (now - updatedAt >= WINDOW_MS) usages.delete(id)
  }
  const created: Usage = { remaining: { ...API_TOKEN_LIMITS }, updatedAt: now, loggedAt: null }
  usages.set(tokenId, created)
  return created
}

/** 1 回分を数える。上限を超えていれば数えずに 429 を返す */
export function limitApiToken(tokenId: string, method: string): NextResponse | null {
  const now = Date.now()
  const usage = currentUsage(tokenId, now)
  const kinds: LimitKind[] = method === 'GET' || method === 'HEAD' ? ['all'] : ['all', 'write']

  const exceeded = kinds.filter((kind) => usage.remaining[kind] < 1)
  if (exceeded.length === 0) {
    for (const kind of kinds) usage.remaining[kind] -= 1
    return null
  }

  // 429 を無視して呼び続けられても、ログがあふれないようにする
  if (usage.loggedAt === null || now - usage.loggedAt >= WINDOW_MS) {
    usage.loggedAt = now
    console.warn(`[api-rate-limit] API token ${tokenId} exceeded the limit (${exceeded.join(', ')})`)
  }

  const waits = exceeded.map((kind) => ((1 - usage.remaining[kind]) * WINDOW_MS) / API_TOKEN_LIMITS[kind])
  const retryAfter = Math.max(1, Math.ceil(Math.max(...waits) / 1000))
  return NextResponse.json(
    { error: 'Too many requests with this API token', code: 'RATE_LIMITED' },
    { status: 429, headers: { 'Retry-After': String(retryAfter) } },
  )
}
