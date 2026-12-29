import { relations } from 'drizzle-orm'
import { identityLocations } from './identity-locations'
import { identityCredentials } from './identity-credentials'
import { nhiLinks } from './nhi-links'
import { integrations } from './integrations'
import { teams } from './teams'
import { teamMembers } from './team-members'
import { teamSlackChannels } from './team-slack-channels'
import { credentialAdmins } from './credential-admins'
import { locationAdmins } from './location-admins'
import { users } from './users'
import { servicePresets } from './service-presets'
import { credentialKeyTypePresets } from './credential-key-type-presets'
import { services } from './services'
import { credentialKeyTypes } from './credential-key-types'
import { locationTypePresets } from './location-type-presets'
import { locationTypes } from './location-types'
import { notes } from './notes'
import { noteCredentials } from './note-credentials'
import { noteAdmins } from './note-admins'
import { scanLogs } from './scan-logs'
import { scanLogEntries } from './scan-log-entries'
import { apiTokens } from './api-tokens'
import { credentialSyncRecords } from './credential-sync-records'

export const identityLocationsRelations = relations(identityLocations, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  admins: many(locationAdmins),
  integration: one(integrations, {
    fields: [identityLocations.integrationId],
    references: [integrations.id],
  }),
  service: one(services, {
    fields: [identityLocations.serviceId],
    references: [services.id],
  }),
  type: one(locationTypes, {
    fields: [identityLocations.typeId],
    references: [locationTypes.id],
  }),
  ownerTeam: one(teams, {
    fields: [identityLocations.ownerTeamId],
    references: [teams.id],
  }),
  // セルフインベントリの管理元インテグレーション（integration とは別の関係）
  managedIntegration: one(integrations, {
    fields: [identityLocations.managedIntegrationId],
    references: [integrations.id],
    relationName: 'managedLocation',
  }),
}))

export const identityCredentialsRelations = relations(identityCredentials, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  admins: many(credentialAdmins),
  noteCredentials: many(noteCredentials),
  syncRecords: many(credentialSyncRecords),
  ownerTeam: one(teams, {
    fields: [identityCredentials.ownerTeamId],
    references: [teams.id],
  }),
  service: one(services, {
    fields: [identityCredentials.serviceId],
    references: [services.id],
  }),
  keyType: one(credentialKeyTypes, {
    fields: [identityCredentials.keyTypeId],
    references: [credentialKeyTypes.id],
  }),
  // セルフインベントリの管理元インテグレーション
  managedIntegration: one(integrations, {
    fields: [identityCredentials.managedIntegrationId],
    references: [integrations.id],
    relationName: 'managedCredential',
  }),
}))

export const nhiLinksRelations = relations(nhiLinks, ({ one }) => ({
  location: one(identityLocations, {
    fields: [nhiLinks.locationId],
    references: [identityLocations.id],
  }),
  credential: one(identityCredentials, {
    fields: [nhiLinks.credentialId],
    references: [identityCredentials.id],
  }),
}))

export const integrationsRelations = relations(integrations, ({ many }) => ({
  identityLocations: many(identityLocations),
  managedCredentials: many(identityCredentials, { relationName: 'managedCredential' }),
  managedLocations: many(identityLocations, { relationName: 'managedLocation' }),
  scanLogs: many(scanLogs),
}))

export const scanLogsRelations = relations(scanLogs, ({ many, one }) => ({
  entries: many(scanLogEntries),
  integration: one(integrations, {
    fields: [scanLogs.integrationId],
    references: [integrations.id],
  }),
  triggeredByUser: one(users, {
    fields: [scanLogs.triggeredBy],
    references: [users.id],
  }),
}))

export const scanLogEntriesRelations = relations(scanLogEntries, ({ one }) => ({
  scanLog: one(scanLogs, {
    fields: [scanLogEntries.scanLogId],
    references: [scanLogs.id],
  }),
}))

export const teamsRelations = relations(teams, ({ many }) => ({
  teamMembers: many(teamMembers),
  slackChannels: many(teamSlackChannels),
}))

export const teamSlackChannelsRelations = relations(teamSlackChannels, ({ one }) => ({
  team: one(teams, {
    fields: [teamSlackChannels.teamId],
    references: [teams.id],
  }),
}))

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
}))

export const usersRelations = relations(users, ({ many }) => ({
  teamMembers: many(teamMembers),
  credentialAdmins: many(credentialAdmins),
  locationAdmins: many(locationAdmins),
  noteAdmins: many(noteAdmins),
}))

export const notesRelations = relations(notes, ({ many, one }) => ({
  noteCredentials: many(noteCredentials),
  admins: many(noteAdmins),
  ownerTeam: one(teams, {
    fields: [notes.ownerTeamId],
    references: [teams.id],
  }),
}))

export const noteCredentialsRelations = relations(noteCredentials, ({ one }) => ({
  note: one(notes, {
    fields: [noteCredentials.noteId],
    references: [notes.id],
  }),
  credential: one(identityCredentials, {
    fields: [noteCredentials.credentialId],
    references: [identityCredentials.id],
  }),
}))

export const noteAdminsRelations = relations(noteAdmins, ({ one }) => ({
  note: one(notes, {
    fields: [noteAdmins.noteId],
    references: [notes.id],
  }),
  user: one(users, {
    fields: [noteAdmins.userId],
    references: [users.id],
  }),
}))

export const credentialAdminsRelations = relations(credentialAdmins, ({ one }) => ({
  credential: one(identityCredentials, {
    fields: [credentialAdmins.credentialId],
    references: [identityCredentials.id],
  }),
  user: one(users, {
    fields: [credentialAdmins.userId],
    references: [users.id],
  }),
}))

export const locationAdminsRelations = relations(locationAdmins, ({ one }) => ({
  location: one(identityLocations, {
    fields: [locationAdmins.locationId],
    references: [identityLocations.id],
  }),
  user: one(users, {
    fields: [locationAdmins.userId],
    references: [users.id],
  }),
}))

export const servicePresetsRelations = relations(servicePresets, ({ many }) => ({
  keyTypePresets: many(credentialKeyTypePresets),
  locationTypePresets: many(locationTypePresets),
  services: many(services),
}))

export const credentialKeyTypePresetsRelations = relations(credentialKeyTypePresets, ({ one }) => ({
  servicePreset: one(servicePresets, {
    fields: [credentialKeyTypePresets.servicePresetId],
    references: [servicePresets.id],
  }),
}))

export const locationTypePresetsRelations = relations(locationTypePresets, ({ one }) => ({
  servicePreset: one(servicePresets, {
    fields: [locationTypePresets.servicePresetId],
    references: [servicePresets.id],
  }),
}))

export const servicesRelations = relations(services, ({ many, one }) => ({
  keyTypes: many(credentialKeyTypes),
  locationTypes: many(locationTypes),
  credentials: many(identityCredentials),
  locations: many(identityLocations),
  preset: one(servicePresets, {
    fields: [services.presetId],
    references: [servicePresets.id],
  }),
}))

export const credentialKeyTypesRelations = relations(credentialKeyTypes, ({ many, one }) => ({
  credentials: many(identityCredentials),
  service: one(services, {
    fields: [credentialKeyTypes.serviceId],
    references: [services.id],
  }),
  preset: one(credentialKeyTypePresets, {
    fields: [credentialKeyTypes.presetId],
    references: [credentialKeyTypePresets.id],
  }),
}))

export const credentialSyncRecordsRelations = relations(credentialSyncRecords, ({ one }) => ({
  credential: one(identityCredentials, {
    fields: [credentialSyncRecords.credentialId],
    references: [identityCredentials.id],
  }),
  service: one(services, {
    fields: [credentialSyncRecords.serviceId],
    references: [services.id],
  }),
}))

export const locationTypesRelations = relations(locationTypes, ({ many, one }) => ({
  locations: many(identityLocations),
  service: one(services, {
    fields: [locationTypes.serviceId],
    references: [services.id],
  }),
  preset: one(locationTypePresets, {
    fields: [locationTypes.presetId],
    references: [locationTypePresets.id],
  }),
}))

export const apiTokensRelations = relations(apiTokens, ({ one }) => ({
  user: one(users, {
    fields: [apiTokens.userId],
    references: [users.id],
  }),
}))
