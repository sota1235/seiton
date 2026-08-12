// resourceType constants
export const RESOURCE_TYPES = {
  IDENTITY_CREDENTIAL: 'identity_credential',
  IDENTITY_LOCATION: 'identity_location',
  NHI_LINK: 'nhi_link',
  TEAM: 'team',
  USER: 'user',
  CREDENTIAL_SERVICE: 'credential_service',
  NOTE: 'note',
  NOTE_TEMPLATE: 'note_template',
} as const

export type ResourceType = (typeof RESOURCE_TYPES)[keyof typeof RESOURCE_TYPES]

// action constants
export const AUDIT_ACTIONS = {
  CREDENTIAL_CREATE: 'credential.create',
  CREDENTIAL_UPDATE: 'credential.update',
  CREDENTIAL_REVOKE: 'credential.revoke',
  ENRICHMENT_CREATE: 'enrichment.create',
  NHI_LINK_CREATE: 'nhi_link.create',
  NHI_LINK_DELETE: 'nhi_link.delete',
  RISK_DETECT: 'risk.detect',
  RISK_RESOLVE: 'risk.resolve',
  TEAM_SYNC_GITHUB: 'team.sync_github',
  TEAM_CREATE: 'team.create',
  TEAM_UPDATE: 'team.update',
  TEAM_DELETE: 'team.delete',
  TEAM_MEMBER_ADD: 'team_member.add',
  TEAM_MEMBER_REMOVE: 'team_member.remove',
  LOCATION_CREATE: 'location.create',
  CREDENTIAL_ADMIN_ADD: 'credential_admin.add',
  CREDENTIAL_ADMIN_REMOVE: 'credential_admin.remove',
  LOCATION_ADMIN_ADD: 'location_admin.add',
  LOCATION_ADMIN_REMOVE: 'location_admin.remove',
  USER_ROLE_UPDATE: 'user.role_update',
  SERVICE_PRESET_ACTIVATE: 'credential_service.preset_activate',
  SERVICE_PRESET_DEACTIVATE: 'credential_service.preset_deactivate',
  CUSTOM_SERVICE_CREATE: 'credential_service.custom_create',
  CUSTOM_SERVICE_DELETE: 'credential_service.custom_delete',
  CUSTOM_KEY_TYPE_CREATE: 'credential_service.key_type_create',
  CUSTOM_KEY_TYPE_DELETE: 'credential_service.key_type_delete',
  NOTE_CREATE: 'note.create',
  NOTE_UPDATE: 'note.update',
  NOTE_DELETE: 'note.delete',
  NOTE_CREDENTIAL_ADD: 'note_credential.add',
  NOTE_CREDENTIAL_REMOVE: 'note_credential.remove',
  NOTE_ADMIN_ADD: 'note_admin.add',
  NOTE_ADMIN_REMOVE: 'note_admin.remove',
  NOTE_TEMPLATE_CREATE: 'note_template.create',
  NOTE_TEMPLATE_UPDATE: 'note_template.update',
  NOTE_TEMPLATE_DELETE: 'note_template.delete',
} as const

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS]
