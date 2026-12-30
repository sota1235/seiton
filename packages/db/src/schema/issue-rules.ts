import { sql } from 'drizzle-orm'
import { index, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'
import { ISSUE_LABEL_COLUMN_LENGTH } from '@seiton/shared'
import { organizations } from './organizations'
import { teams } from './teams'

/** 作成する Issue の設定を、対象のオーナーチームごとに決める表（docs/specs/spec-issue-tracker.md §4） */
export const issueRules = pgTable('issue_rules', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // Issue を作る先の種別（IssueIntegrationType）。使うラベルや書式が違うため、種別ごとに分ける。
  // 接続そのものには紐付けない。つなぎ直しても、チームが決めた設定を残すため
  integrationType: varchar('integration_type', { length: 50 }).notNull(),
  // NULL は、オーナーチームの設定がないときの設定。チームを削除したら行ごと消し、NULL には変えない
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id, { onDelete: 'cascade' }),
  labels: varchar('labels', { length: ISSUE_LABEL_COLUMN_LENGTH }).array().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  teamUniq: uniqueIndex('issue_rules_team_unique').on(table.organizationId, table.integrationType, table.ownerTeamId),
  defaultUniq: uniqueIndex('issue_rules_default_unique')
    .on(table.organizationId, table.integrationType)
    .where(sql`${table.ownerTeamId} IS NULL`),
  ownerTeamIdx: index('idx_issue_rules_owner_team').on(table.ownerTeamId),
}))
