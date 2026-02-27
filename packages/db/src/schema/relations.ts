import { relations } from 'drizzle-orm'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'
import { nhiLinks } from './nhi-links'

export const identityLocationsRelations = relations(identityLocations, ({ many }) => ({
  nhiLinks: many(nhiLinks),
}))

export const identitySubstancesRelations = relations(identitySubstances, ({ many }) => ({
  nhiLinks: many(nhiLinks),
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
