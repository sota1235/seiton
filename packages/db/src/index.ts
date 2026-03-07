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
export { RESOURCE_TYPES, AUDIT_ACTIONS } from './audit-log-constants'
export type { ResourceType, AuditAction } from './audit-log-constants'
export { performEnrichment, EnrichmentError } from './services/enrichment-service'
export type { EnrichmentParams, EnrichmentResult } from './services/enrichment-service'
export { createSubstance, updateSubstance, revokeSubstance, linkLocationToSubstance, unlinkLocationFromSubstance, createManualLocation, SubstanceServiceError } from './services/substance-service'
export type { CreateSubstanceParams, UpdateSubstanceParams, RevokeSubstanceParams, LinkLocationToSubstanceParams, UnlinkLocationFromSubstanceParams, CreateManualLocationParams } from './services/substance-service'
export {
  createTeam,
  updateTeam,
  deleteTeam,
  addTeamMember,
  removeTeamMember,
  syncTeamsFromGitHub,
  TeamServiceError,
} from './services/team-service'
export type {
  CreateTeamParams,
  UpdateTeamParams,
  DeleteTeamParams,
  AddTeamMemberParams,
  RemoveTeamMemberParams,
  SyncTeamsFromGitHubParams,
  SyncTeamsFromGitHubResult,
  GitHubTeamInput,
} from './services/team-service'
export {
  addSubstanceAdmin,
  removeSubstanceAdmin,
  addLocationAdmin,
  removeLocationAdmin,
  AdminServiceError,
} from './services/admin-service'
export type {
  AddSubstanceAdminParams,
  RemoveSubstanceAdminParams,
  AddLocationAdminParams,
  RemoveLocationAdminParams,
} from './services/admin-service'
export {
  updateUserRole,
  UserServiceError,
} from './services/user-service'
export type {
  UpdateUserRoleParams,
} from './services/user-service'
