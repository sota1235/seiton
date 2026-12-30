import type { SyncPreviewResult } from '@seiton/shared'
import type { SiteAdapter } from '../adapters/types'

/** ページ右上の案内を出すかどうかの判定と、その記録（拡張の中だけに保存し、seiton には送らない） */

const DAY_MS = 24 * 60 * 60 * 1000
export const REMIND_AFTER_MS = 30 * DAY_MS
export const SNOOZE_MS = 7 * DAY_MS

const RECORD_PREFIX = 'syncPrompt:'
const USER_KEY = 'syncPromptUser'

export type PromptRecord = {
  /** 最後に同期したか、同期するものがないことを確かめた時刻 */
  confirmedAt?: number
  /** 「閉じる」を押したあと、案内を出さない期限 */
  snoozedUntil?: number
  /** 「このページでは表示しない」を選んだ */
  hidden?: boolean
}

export type StorageArea = {
  get(keys: string | null): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
}

export function isPromptDue(record: PromptRecord, now: number): boolean {
  if (record.hidden) return false
  if (record.snoozedUntil !== undefined && now < record.snoozedUntil) return false
  return record.confirmedAt === undefined || now - record.confirmedAt >= REMIND_AFTER_MS
}

/**
 * 同期を勧めるものがないか。popup は新規と更新だけを既定で選ぶため、それに合わせる。
 * 重複疑いは、人が見て同期しないと決めることがあるので、残っていてもよい
 */
export function isNothingToSync(preview: SyncPreviewResult): boolean {
  return (
    preview.disappeared.length === 0 &&
    preview.items.every((item) => item.disposition !== 'create' && item.disposition !== 'update')
  )
}

/** サービスの一覧ページがある Origin。案内のオン・オフは、この権限の有無で表す */
export function promptOrigins(adapters: SiteAdapter[]): string[] {
  const origins = adapters.flatMap((adapter) => adapter.listPages).map((page) => `${new URL(page).origin}/*`)
  return [...new Set(origins)]
}

/** 接続先・seiton のユーザー・ページの種類ごとに分けて記録する */
export class PromptStore {
  constructor(
    private readonly storage: StorageArea,
    private readonly baseUrl: string,
  ) {}

  private async key(adapterId: string): Promise<string> {
    const user = (await this.storage.get(USER_KEY))[USER_KEY] as { baseUrl: string; id: string } | undefined
    // popup を一度も開いていなければユーザーが分からない。その間の記録は、分かった後には引き継がない
    const userId = user?.baseUrl === this.baseUrl ? user.id : ''
    return `${RECORD_PREFIX}${this.baseUrl}|${userId}|${adapterId}`
  }

  /** 案内を出すたびに seiton へ問い合わせないよう、popup で確かめたユーザーを覚えておく */
  async rememberUser(id: string): Promise<void> {
    await this.storage.set({ [USER_KEY]: { baseUrl: this.baseUrl, id } })
  }

  async get(adapterId: string): Promise<PromptRecord> {
    const key = await this.key(adapterId)
    return ((await this.storage.get(key))[key] as PromptRecord | undefined) ?? {}
  }

  async update(adapterId: string, patch: PromptRecord): Promise<void> {
    const key = await this.key(adapterId)
    await this.storage.set({ [key]: { ...(await this.get(adapterId)), ...patch } })
  }
}

/** 案内をオフにしたら「閉じる」と「表示しない」を忘れる。次にオンにしたとき、また表示するため */
export async function forgetDismissals(storage: StorageArea, adapterIds: string[]): Promise<void> {
  const all = await storage.get(null)
  const updates: Record<string, PromptRecord> = {}
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(RECORD_PREFIX) || !adapterIds.some((id) => key.endsWith(`|${id}`))) continue
    const { confirmedAt } = value as PromptRecord
    updates[key] = confirmedAt === undefined ? {} : { confirmedAt }
  }
  await storage.set(updates)
}
