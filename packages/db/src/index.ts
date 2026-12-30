import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import {
  DATABASE_POOL_MAX_DEFAULT,
  buildPostgresPoolOptions,
} from '@seiton/shared/database-pool'
import * as schema from './schema/index'

const connectionString = process.env['DATABASE_URL']
if (!connectionString) {
  throw new Error('DATABASE_URL is not set')
}

// Cloud SQL の Unix ソケット接続時に使用。postgres パッケージは接続文字列内の
// unix socket パス（例: /cloudsql/project:region:instance）を正しく解釈できないため、
// host オプションとして別途渡す必要がある
const socketPath = process.env['INSTANCE_UNIX_SOCKET']
// プール上限とアイドル接続の返却を必ず設定する（@seiton/shared/database-pool 参照。
// 未設定だと膨らんだプールが接続枠を占有し続け、migration ジョブが接続できなくなる）
const client = postgres(connectionString, {
  ...buildPostgresPoolOptions(process.env['DATABASE_POOL_MAX'], DATABASE_POOL_MAX_DEFAULT),
  ...(socketPath ? { host: socketPath } : {}),
})
export const db = drizzle(client, { schema })
export * from './schema/index'
export { createAuditLog } from './audit-log-helper'
export { isHumanActor, assertValidActor, InvalidActorError } from './actor'
export type { Actor, ActorType, HumanActor, NonSystemActor, NonSlackActor } from './actor'
export type { CreateAuditLogParams } from './audit-log-helper'
export { RESOURCE_TYPES, AUDIT_ACTIONS } from './audit-log-constants'
export type { ResourceType, AuditAction } from './audit-log-constants'
export { LOCATION_TYPE_KEYS } from './location-type-keys'
export type { LocationTypeKey } from './location-type-keys'
export { declineInputRequest, listInputRequests, sendInputRequest, InputRequestError, INPUT_REQUESTS_PER_HOUR, assertCanSendInputRequest } from './services/input-request-service'
export type { InputRequestMessage, InputRequestSummary } from './services/input-request-service'
export { performEnrichment, EnrichmentError } from './services/enrichment-service'
export type { EnrichmentParams, EnrichmentResult } from './services/enrichment-service'
export { createCredential, updateCredential, archiveCredential, restoreCredential, setCredentialPlannedAction, linkLocationToCredential, unlinkLocationFromCredential, createManualLocation, createManualLocationForCredential, updateManualLocation, deleteManualLocation, restoreManualLocation, CredentialServiceError } from './services/credential-service'
export {
  syncManagedInventory,
  releaseManagedInventory,
  assertNotManagedByIntegration,
  updateManagedCredentialConfigUrl,
  ManagedInventoryError,
} from './services/managed-inventory-service'
export type {
  SyncManagedInventoryParams,
  SyncManagedInventoryResult,
  ReleaseManagedInventoryParams,
} from './services/managed-inventory-service'
export type { CreateCredentialParams, UpdateCredentialParams, ArchiveCredentialParams, RestoreCredentialParams, SetCredentialPlannedActionParams, LinkLocationToCredentialParams, UnlinkLocationFromCredentialParams, CreateManualLocationParams, CreateManualLocationForCredentialParams, UpdateManualLocationParams, DeleteManualLocationParams } from './services/credential-service'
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
  addCredentialAdmin,
  removeCredentialAdmin,
  addLocationAdmin,
  removeLocationAdmin,
  AdminServiceError,
} from './services/admin-service'
export type {
  AddCredentialAdminParams,
  RemoveCredentialAdminParams,
  AddLocationAdminParams,
  RemoveLocationAdminParams,
} from './services/admin-service'
export {
  userBelongsToOrg,
  usersBelongToOrg,
  teamBelongsToOrg,
} from './services/tenant-validation'
export {
  findActiveUserByEmail,
  removeUser,
  updateUserRole,
  UserServiceError,
} from './services/user-service'
export type {
  UpdateUserRoleParams,
} from './services/user-service'
export {
  createApiToken,
  listApiTokens,
  revokeApiToken,
  authenticateApiToken,
  ApiTokenServiceError,
} from './services/api-token-service'
export type {
  CreateApiTokenParams,
  ListApiTokensParams,
  RevokeApiTokenParams,
  ApiTokenAuthResult,
} from './services/api-token-service'
export {
  getCredentialReplacements,
  getReplacementPreview,
  replaceCredential,
  undoCredentialReplacement,
  type ReplacementInherit,
  type ReplacementPreview,
} from './services/credential-replacement-service'
export { createCliAuthCode, exchangeCliAuthCode, CliAuthCodeError } from './services/cli-auth-service'
export { refreshCliLogin, revokeCliLogin } from './services/cli-login-service'
export type { RefreshCliLoginResult } from './services/cli-login-service'
export type { CreateCliAuthCodeParams } from './services/cli-auth-service'
export {
  createNote,
  updateNote,
  deleteNote,
  listNotes,
  getNoteDetail,
  addNoteCredentials,
  removeNoteCredential,
  addNoteAdmin,
  removeNoteAdmin,
  assertNoteManageable,
  resolveEffectiveMetadataBulk,
  resolveEffectiveMetadataForCredential,
  NoteServiceError,
} from './services/note-service'
export type {
  CreateNoteParams,
  UpdateNoteParams,
  DeleteNoteParams,
  ListNotesParams,
  NoteListItem,
  NoteCategory,
  NoteStatus,
  EffectiveMetadata,
  ResolveEffectiveMetadataResult,
} from './services/note-service'
export {
  listNoteTemplates,
  createNoteTemplate,
  updateNoteTemplate,
  deleteNoteTemplate,
  NoteTemplateServiceError,
} from './services/note-template-service'
export type {
  CreateNoteTemplateParams,
  UpdateNoteTemplateParams,
  DeleteNoteTemplateParams,
} from './services/note-template-service'
export {
  createIntegration,
  discardCreatedIntegration,
  disconnectIntegration,
  renameIntegration,
  updateIntegrationConfig,
  recordIntegrationCredentialUpdate,
  recordIntegrationCredentialDeletion,
  IntegrationServiceError,
} from './services/integration-service'
export type {
  CreateIntegrationParams,
  DisconnectIntegrationParams,
  RenameIntegrationParams,
  RecordIntegrationCredentialUpdateParams,
  RecordIntegrationCredentialDeletionParams,
} from './services/integration-service'
export { listIntegrationHistory } from './services/integration-history-service'
export type { ListIntegrationHistoryParams } from './services/integration-history-service'
export {
  listScanLogs,
  getScanLogDetail,
  getLatestScanLogs,
  insertScanLogEntries,
  recoverStaleRunningScanLogs,
  cleanupOldScanLogs,
  SCAN_LOG_RETENTION_DAYS,
  SCAN_LOG_RUNNING_TIMEOUT_MS,
} from './services/scan-log-service'
export type {
  ScanLogStatus,
  ScanLogTrigger,
  ScanLogEntryLevel,
  ScanLogEntryInput,
  ScanLogSummary,
  ScanLogCursor,
  ScanLogDetail,
  ScanLogEntryRecord,
  ListScanLogsParams,
  ListScanLogsResult,
  LatestScanLog,
} from './services/scan-log-service'
export {
  getServicePresets,
  getActiveServices,
  activatePreset,
  deactivatePreset,
  createCustomService,
  renameCustomService,
  deleteCustomService,
  createCustomKeyType,
  deleteCustomKeyType,
  createCustomLocationType,
  deleteCustomLocationType,
  resolveServiceKeyType,
  resolveLocationType,
  validateServiceKeyTypeBelongsToOrg,
  validateLocationServiceTypeBelongsToOrg,
  autoActivateForIntegration,
  ServiceConfigError,
} from './services/service-config-service'
export {
  listOnePasswordSyncTargets,
  updateOnePasswordSyncTargetStatuses,
  deleteOnePasswordSyncTarget,
  onepasswordSyncTargetChangesAffectLocations,
  OnePasswordSyncTargetError,
  ONEPASSWORD_SYNC_TARGET_STATUSES,
  ONEPASSWORD_SYNC_TARGET_MAX_ROWS,
  ONEPASSWORD_SYNC_TARGET_MAX_APPROVED,
} from './services/onepassword-sync-target-service'
export type {
  OnePasswordSyncTargetStatus,
  UpdateOnePasswordSyncTargetStatusesParams,
  DeleteOnePasswordSyncTargetParams,
} from './services/onepassword-sync-target-service'
export {
  findActiveScanLog,
  createQueuedScanLogInTx,
  listScanTargets,
} from './services/scan-log-service'
export type {
  DbTransaction,
  ActiveScanLog,
  CreateQueuedScanLogParams,
  ScanTarget,
} from './services/scan-log-service'
export {
  findTenantServiceAccount,
  recordTenantServiceAccount,
  markTenantServiceAccountDisabled,
  hasOtherTenantServiceAccountIntegrations,
  isTenantServiceAccountOwnedBy,
} from './services/gcp-tenant-service-account-service'
export type {
  GCPTenantServiceAccount,
  RecordTenantServiceAccountParams,
} from './services/gcp-tenant-service-account-service'
export {
  previewCredentialSync,
  applyCredentialSync,
  ExtensionSyncError,
} from './services/extension-sync-service'
export type {
  PreviewCredentialSyncParams,
  ApplyCredentialSyncParams,
} from './services/extension-sync-service'
export {
  issuerPresentSql,
  issuerAliveSql,
  upcomingRotationDueAtSql,
  upcomingIssuerExpiresAtSql,
  rotationDueConditions,
  expiringSoonConditions,
  expiredConditions,
  findCredentialDeadlines,
} from './services/credential-deadline-service'
export type {
  CredentialDeadline,
  CredentialDeadlineGroup,
  CredentialDeadlines,
  CredentialDeadlineScope,
  DeadlinePeriod,
} from './services/credential-deadline-service'
export {
  OrganizationServiceError,
  listAllowedDomains,
  updateAllowedDomains,
} from './services/organization-service'
export type { UpdateAllowedDomainsParams } from './services/organization-service'
export {
  InvitationServiceError,
  listInvitations,
  createInvitation,
  cancelInvitation,
} from './services/invitation-service'
export type {
  CancelInvitationParams,
  CreateInvitationParams,
  Invitation,
} from './services/invitation-service'
export { resolveSignIn } from './services/sign-in-service'
export type { ResolveSignInParams, SignInResolution } from './services/sign-in-service'
export {
  listSlackNotificationTargets,
  getSlackNotificationChannel,
  updateSlackNotificationChannel,
  listDeadlineDmRecipients,
  updateDeadlineDm,
} from './services/slack-notification-service'
export type {
  DeadlineDmRecipient,
  SlackNotificationTarget,
  UpdateDeadlineDmParams,
  UpdateSlackNotificationChannelParams,
} from './services/slack-notification-service'
export {
  assertTeamNotificationsManageable,
  assertTeamSlackChannelAddable,
  getTeamSlackChannels,
  addTeamSlackChannel,
  removeTeamSlackChannel,
  TEAM_SLACK_CHANNEL_MAX,
} from './services/team-slack-channel-service'
export type { ChangeTeamSlackChannelParams } from './services/team-slack-channel-service'
export {
  getUnlinkedTasks,
  countUnlinkedTasks,
  countRotationDueTasks,
  countNoteUnattachedTasks,
  getRotationDueTasks,
  getNoteUnattachedTasks,
  getExpiringSoonTasks,
  countExpiringSoonTasks,
  getExpiredTasks,
  countExpiredTasks,
  getRevokePendingTasks,
  countRevokePendingTasks,
  getIssuerDeadTasks,
  countIssuerDeadTasks,
  getIssuerMissingTasks,
  countIssuerMissingTasks,
  getLinksAllDeadTasks,
  countLinksAllDeadTasks,
  getDeadKeyDeployedTasks,
  countDeadKeyDeployedTasks,
  getIntegrationDisconnectedTasks,
  countIntegrationDisconnectedTasks,
  getArchivedButPresentTasks,
  countArchivedButPresentTasks,
} from './services/task-service'
export type { TaskItem } from './services/task-service'
export { isUniqueViolation } from './services/db-errors'
export {
  IssueLinkError,
  beginIssueLink,
  completeIssueLink,
  discardCreatingIssueLink,
  endIssueLink,
  findActiveIssueLink,
  findActiveIssueLinkById,
  findIssueIntegration,
  findResolvedIssueLinkIds,
  getIssueTasksForSubject,
  issueTaskSubject,
  listActiveIssueLinks,
  listIssueSyncTargets,
  listOpenIssueLinks,
  markIssuesUnavailable,
  recordIssueLinkError,
  saveIssueStates,
  setIssueSyncError,
  toIssueLinkSummary,
  unlinkIssue,
} from './services/issue-link-service'
export type { IssueLink, IssueLinkSummary, IssueSubject, IssueTask } from './services/issue-link-service'
export {
  getDefaultIssueLabels,
  getIssueLabelsForSubject,
  getTeamIssueLabels,
  saveDefaultIssueLabels,
  saveTeamIssueLabels,
} from './services/issue-rule-service'
export type { TeamIssueLabels } from './services/issue-rule-service'
export {
  cancelLeakDismissal,
  dismissLeak,
  findLeakKeyType,
  getLeak,
  getLeakByIdentifier,
  getLeakedTasks,
  LeakError,
} from './services/leak-task-service'
export type { LeakDetail, LeakedTask, LeakState } from './services/leak-task-service'
export { listPendingLeaks, loadLeaksToNotify, markLeaksNotified } from './services/leak-notification-service'
export type { LeakToNotify, PendingLeaks } from './services/leak-notification-service'
export { importLeakFindings } from './services/leak-service'
export type { ImportLeakFindingsParams, ImportLeakFindingsResult } from './services/leak-service'
export { loadOwnerDirectoryInTx, syncLocationOwnersInTx } from './services/location-owner-service'
export type { SyncLocationOwnersParams, SyncLocationOwnersResult } from './services/location-owner-service'
export { listAwsConnections } from './services/aws-role-audit-service'
export {
  EXTERNAL_ID_CHECK_MERGED_AT,
  awsAccountIdOfRoleArn,
  findAwsConnectionsToReview,
  parseVerifiedSince,
} from './services/aws-role-audit'
export type {
  AwsConnection,
  AwsConnectionReviewReason,
  AwsConnectionToReview,
} from './services/aws-role-audit'
