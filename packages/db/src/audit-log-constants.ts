// resourceType constants
export const RESOURCE_TYPES = {
  IDENTITY_SUBSTANCE: 'identity_substance',
  IDENTITY_LOCATION: 'identity_location',
  NHI_LINK: 'nhi_link',
} as const

export type ResourceType = (typeof RESOURCE_TYPES)[keyof typeof RESOURCE_TYPES]

// action constants
export const AUDIT_ACTIONS = {
  SUBSTANCE_CREATE: 'substance.create',
  SUBSTANCE_UPDATE: 'substance.update',
  SUBSTANCE_REVOKE: 'substance.revoke',
  ENRICHMENT_CREATE: 'enrichment.create',
  NHI_LINK_CREATE: 'nhi_link.create',
  RISK_DETECT: 'risk.detect',
  RISK_RESOLVE: 'risk.resolve',
} as const

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS]
