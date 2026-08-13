import { relations } from 'drizzle-orm'
import { identityLocations } from './identity-locations'
import { identityCredentials } from './identity-credentials'
import { nhiLinks } from './nhi-links'
import { integrations } from './integrations'
import { teams } from './teams'
import { teamMembers } from './team-members'
import { credentialAdmins } from './credential-admins'
import { locationAdmins } from './location-admins'
import { users } from './users'
import { credentialServicePresets } from './credential-service-presets'
import { credentialKeyTypePresets } from './credential-key-type-presets'
import { credentialServices } from './credential-services'
import { credentialKeyTypes } from './credential-key-types'
import { locationServicePresets } from './location-service-presets'
import { locationTypePresets } from './location-type-presets'
import { locationServices } from './location-services'
import { locationTypes } from './location-types'
import { notes } from './notes'
import { noteCredentials } from './note-credentials'
import { noteAdmins } from './note-admins'

export const identityLocationsRelations = relations(identityLocations, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  admins: many(locationAdmins),
  integration: one(integrations, {
    fields: [identityLocations.integrationId],
    references: [integrations.id],
  }),
  service: one(locationServices, {
    fields: [identityLocations.serviceId],
    references: [locationServices.id],
  }),
  type: one(locationTypes, {
    fields: [identityLocations.typeId],
    references: [locationTypes.id],
  }),
}))

export const identityCredentialsRelations = relations(identityCredentials, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  admins: many(credentialAdmins),
  noteCredentials: many(noteCredentials),
  ownerTeam: one(teams, {
    fields: [identityCredentials.ownerTeamId],
    references: [teams.id],
  }),
  service: one(credentialServices, {
    fields: [identityCredentials.serviceId],
    references: [credentialServices.id],
  }),
  keyType: one(credentialKeyTypes, {
    fields: [identityCredentials.keyTypeId],
    references: [credentialKeyTypes.id],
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
}))

export const teamsRelations = relations(teams, ({ many }) => ({
  teamMembers: many(teamMembers),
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

export const credentialServicePresetsRelations = relations(credentialServicePresets, ({ many }) => ({
  keyTypePresets: many(credentialKeyTypePresets),
  services: many(credentialServices),
}))

export const credentialKeyTypePresetsRelations = relations(credentialKeyTypePresets, ({ one }) => ({
  servicePreset: one(credentialServicePresets, {
    fields: [credentialKeyTypePresets.servicePresetId],
    references: [credentialServicePresets.id],
  }),
}))

export const credentialServicesRelations = relations(credentialServices, ({ many, one }) => ({
  keyTypes: many(credentialKeyTypes),
  credentials: many(identityCredentials),
  preset: one(credentialServicePresets, {
    fields: [credentialServices.presetId],
    references: [credentialServicePresets.id],
  }),
}))

export const credentialKeyTypesRelations = relations(credentialKeyTypes, ({ many, one }) => ({
  credentials: many(identityCredentials),
  service: one(credentialServices, {
    fields: [credentialKeyTypes.serviceId],
    references: [credentialServices.id],
  }),
  preset: one(credentialKeyTypePresets, {
    fields: [credentialKeyTypes.presetId],
    references: [credentialKeyTypePresets.id],
  }),
}))

export const locationServicePresetsRelations = relations(locationServicePresets, ({ many }) => ({
  typePresets: many(locationTypePresets),
  services: many(locationServices),
}))

export const locationTypePresetsRelations = relations(locationTypePresets, ({ one }) => ({
  servicePreset: one(locationServicePresets, {
    fields: [locationTypePresets.servicePresetId],
    references: [locationServicePresets.id],
  }),
}))

export const locationServicesRelations = relations(locationServices, ({ many, one }) => ({
  types: many(locationTypes),
  locations: many(identityLocations),
  preset: one(locationServicePresets, {
    fields: [locationServices.presetId],
    references: [locationServicePresets.id],
  }),
}))

export const locationTypesRelations = relations(locationTypes, ({ many, one }) => ({
  locations: many(identityLocations),
  service: one(locationServices, {
    fields: [locationTypes.serviceId],
    references: [locationServices.id],
  }),
  preset: one(locationTypePresets, {
    fields: [locationTypes.presetId],
    references: [locationTypePresets.id],
  }),
}))
