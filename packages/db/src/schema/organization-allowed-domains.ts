import { index, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

/**
 * メールアドレスのドメインが一致すれば、招待なしで組織に入れるドメイン。
 * ログインした人の組織を 1 つに決められるよう、1 つのドメインは 1 つの組織だけが登録できる
 */
export const organizationAllowedDomains = pgTable('organization_allowed_domains', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  domain: varchar('domain', { length: 253 }).notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  organizationIdx: index('organization_allowed_domains_organization_id_idx').on(table.organizationId),
}))
