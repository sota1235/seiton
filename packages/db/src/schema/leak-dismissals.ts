import { pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'
import type { LeakDismissalReason } from '@seiton/shared'
import { organizations } from './organizations'
import { users } from './users'

/**
 * 漏洩したキーを「対応不要」にした記録（docs/specs/spec-leak-matching.md §3）。取り消すと行を消す。
 * covered_until より後に新しい場所で見つかったキーは、対応不要とみなさない
 */
export const leakDismissals = pgTable('leak_dismissals', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // leak_findings.identifier
  identifier: varchar('identifier', { length: 50 }).notNull(),
  // 'test' | 'revoked' | 'accepted'
  reason: varchar('reason', { length: 50 }).$type<LeakDismissalReason>().notNull(),
  note: varchar('note', { length: 500 }),
  dismissedBy: varchar('dismissed_by', { length: 36 }).notNull().references(() => users.id),
  dismissedAt: timestamp('dismissed_at', { withTimezone: true }).notNull(),
  // 対応不要にした人が見ていた場所のうち、最後に見つかったものの first_detected_at。
  // 画面を開いている間に取り込まれた場所を、見ないまま対応不要にしないため dismissed_at と分ける
  coveredUntil: timestamp('covered_until', { withTimezone: true }).notNull(),
}, (table) => ({
  keyUniq: uniqueIndex('leak_dismissals_key_unique').on(table.organizationId, table.identifier),
}))
