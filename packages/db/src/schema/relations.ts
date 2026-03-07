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

export const identityLocationsRelations = relations(identityLocations, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  admins: many(locationAdmins),
  integration: one(integrations, {
    fields: [identityLocations.integrationId],
    references: [integrations.id],
  }),
}))

export const identityCredentialsRelations = relations(identityCredentials, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  admins: many(credentialAdmins),
  ownerTeam: one(teams, {
    fields: [identityCredentials.ownerTeamId],
    references: [teams.id],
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
