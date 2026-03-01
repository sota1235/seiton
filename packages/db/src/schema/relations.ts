import { relations } from 'drizzle-orm'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'
import { nhiLinks } from './nhi-links'
import { integrations } from './integrations'
import { risks } from './risks'
import { policies } from './policies'
import { teams } from './teams'
import { teamMembers } from './team-members'
import { substanceAdmins } from './substance-admins'
import { locationAdmins } from './location-admins'
import { users } from './users'

export const identityLocationsRelations = relations(identityLocations, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  risks: many(risks),
  admins: many(locationAdmins),
  integration: one(integrations, {
    fields: [identityLocations.integrationId],
    references: [integrations.id],
  }),
}))

export const identitySubstancesRelations = relations(identitySubstances, ({ many, one }) => ({
  nhiLinks: many(nhiLinks),
  risks: many(risks),
  admins: many(substanceAdmins),
  ownerTeam: one(teams, {
    fields: [identitySubstances.ownerTeamId],
    references: [teams.id],
  }),
}))

export const nhiLinksRelations = relations(nhiLinks, ({ one }) => ({
  location: one(identityLocations, {
    fields: [nhiLinks.locationId],
    references: [identityLocations.id],
  }),
  substance: one(identitySubstances, {
    fields: [nhiLinks.substanceId],
    references: [identitySubstances.id],
  }),
}))

export const integrationsRelations = relations(integrations, ({ many }) => ({
  identityLocations: many(identityLocations),
}))

export const risksRelations = relations(risks, ({ one }) => ({
  policy: one(policies, {
    fields: [risks.policyId],
    references: [policies.id],
  }),
  location: one(identityLocations, {
    fields: [risks.locationId],
    references: [identityLocations.id],
  }),
  substance: one(identitySubstances, {
    fields: [risks.substanceId],
    references: [identitySubstances.id],
  }),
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
  substanceAdmins: many(substanceAdmins),
  locationAdmins: many(locationAdmins),
}))

export const substanceAdminsRelations = relations(substanceAdmins, ({ one }) => ({
  substance: one(identitySubstances, {
    fields: [substanceAdmins.substanceId],
    references: [identitySubstances.id],
  }),
  user: one(users, {
    fields: [substanceAdmins.userId],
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
