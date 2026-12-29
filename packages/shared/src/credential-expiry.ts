/** 期限の何日前から「期限が近い」とみなすか */
export const EXPIRING_SOON_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * ローテーション間隔から、期限の何日前に知らせるかを決める。
 * 間隔が短い鍵は、常に「期限が近い」にならないよう間隔の 3 分の 1 までに抑える
 * （要対応の導出 credential-deadline-service.ts の SQL も同じ計算をしている。変えるときは両方直すこと）
 */
export function rotationNoticeDays(rotationPeriodDays: number): number {
  return Math.min(EXPIRING_SOON_DAYS, Math.max(1, Math.floor(rotationPeriodDays / 3)))
}

export type DeadlineState = 'ok' | 'soon' | 'passed'

export function getDeadlineState(deadline: Date, noticeDays: number, now: Date = new Date()): DeadlineState {
  const remaining = deadline.getTime() - now.getTime()
  if (remaining <= 0) return 'passed'
  return remaining <= noticeDays * DAY_MS ? 'soon' : 'ok'
}

/**
 * 発行元が返した有効期限を Date にする。期限なし・解釈できない値は null。
 * Google Cloud は期限のない鍵に 9999-12-31 を返すため、期限なしとして扱う
 */
export function parseIssuerExpiry(value: unknown): Date | null {
  if (typeof value !== 'string' || value === '') return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() >= 9999) return null
  return date
}
