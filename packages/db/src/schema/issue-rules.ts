import { sql } from 'drizzle-orm'
import { index, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'
import { integrations } from './integrations'
import { organizations } from './organizations'
import { teams } from './teams'

/** 作成する Issue の設定を、対象のオーナーチームごとに決める表（docs/specs/spec-issue-tracker.md §4） */
export const issueRules = pgTable('issue_rules', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  integrationId: varchar('integration_id', { length: 36 }).notNull().references(() => integrations.id, { onDelete: 'cascade' }),
  // NULL は、どのチームの設定も当てはまらないときの設定。チームを削除したら行ごと消し、NULL には変えない
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id, { onDelete: 'cascade' }),
  labels: varchar('labels', { length: 50 }).array().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  teamUniq: uniqueIndex('issue_rules_team_unique').on(table.integrationId, table.ownerTeamId),
  defaultUniq: uniqueIndex('issue_rules_default_unique')
    .on(table.integrationId)
    .where(sql`${table.ownerTeamId} IS NULL`),
  organizationIdx: index('idx_issue_rules_organization').on(table.organizationId),
  ownerTeamIdx: index('idx_issue_rules_owner_team').on(table.ownerTeamId),
}))
