import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index'

const connectionString = process.env['DATABASE_URL']
if (!connectionString) {
  throw new Error('DATABASE_URL is not set')
}

const client = postgres(connectionString)
export const db = drizzle(client, { schema })
export * from './schema/index'
export { syncGitHubIntegration } from './sync-github-integration'
export { createAuditLog } from './audit-log-helper'
export type { CreateAuditLogParams } from './audit-log-helper'
export { performEnrichment, EnrichmentError } from './services/enrichment-service'
export type { EnrichmentParams, EnrichmentResult } from './services/enrichment-service'
export { createSubstance, updateSubstance, revokeSubstance, SubstanceServiceError } from './services/substance-service'
export type { CreateSubstanceParams, UpdateSubstanceParams, RevokeSubstanceParams } from './services/substance-service'
