// resourceType constants
export const RESOURCE_TYPES = {
  IDENTITY_CREDENTIAL: 'identity_credential',
  IDENTITY_LOCATION: 'identity_location',
  NHI_LINK: 'nhi_link',
  TEAM: 'team',
  USER: 'user',
  SERVICE: 'service',
  NOTE: 'note',
  NOTE_TEMPLATE: 'note_template',
  INTEGRATION: 'integration',
  API_TOKEN: 'api_token',
  ORGANIZATION: 'organization',
  INVITATION: 'invitation',
  // 台帳にない漏洩したキー。台帳にあるものは IDENTITY_CREDENTIAL として残す
  LEAK: 'leak',
  CREDENTIAL_SYNC_RECORD: 'credential_sync_record',
} as const

export type ResourceType = (typeof RESOURCE_TYPES)[keyof typeof RESOURCE_TYPES]

// action constants
export const AUDIT_ACTIONS = {
  CREDENTIAL_CREATE: 'credential.create',
  CREDENTIAL_UPDATE: 'credential.update',
  CREDENTIAL_REVOKE: 'credential.revoke', // 旧アクション。既存の監査ログ表示のために残す（新規記録には使わない）
  CREDENTIAL_ARCHIVE: 'credential.archive',
  CREDENTIAL_RESTORE: 'credential.restore',
  CREDENTIAL_PLANNED_ACTION_UPDATE: 'credential.planned_action_update',
  // キーの入れ替え。古いキーと新しいキーの両方の履歴に残す
  CREDENTIAL_REPLACE: 'credential.replace',
  CREDENTIAL_REPLACE_UNDO: 'credential.replace_undo',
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
  TEAM_SLACK_CHANNEL_ADD: 'team_slack_channel.add',
  TEAM_SLACK_CHANNEL_REMOVE: 'team_slack_channel.remove',
  TEAM_ISSUE_LABELS_UPDATE: 'team.issue_labels_update',
  LOCATION_CREATE: 'location.create',
  LOCATION_UPDATE: 'location.update',
  LOCATION_DELETE: 'location.delete', // アーカイブ（soft delete）。表示名は「アーカイブ」
  LOCATION_RESTORE: 'location.restore',
  CREDENTIAL_ADMIN_ADD: 'credential_admin.add',
  CREDENTIAL_ADMIN_REMOVE: 'credential_admin.remove',
  LOCATION_ADMIN_ADD: 'location_admin.add',
  LOCATION_ADMIN_REMOVE: 'location_admin.remove',
  USER_ROLE_UPDATE: 'user.role_update',
  USER_INVITE: 'user.invite',
  USER_INVITATION_CANCEL: 'user.invitation_cancel',
  USER_JOIN: 'user.join',
  USER_REMOVE: 'user.remove',
  // サービス（Credential / Location 共有）操作。
  // 旧 credential_service.* / location_service.* の監査行は履歴としてそのまま残る
  SERVICE_PRESET_ACTIVATE: 'service.preset_activate',
  SERVICE_PRESET_DEACTIVATE: 'service.preset_deactivate',
  CUSTOM_SERVICE_CREATE: 'service.custom_create',
  CUSTOM_SERVICE_UPDATE: 'service.custom_update',
  CUSTOM_SERVICE_DELETE: 'service.custom_delete',
  CUSTOM_KEY_TYPE_CREATE: 'service.key_type_create',
  CUSTOM_KEY_TYPE_DELETE: 'service.key_type_delete',
  CUSTOM_LOCATION_TYPE_CREATE: 'service.location_type_create',
  CUSTOM_LOCATION_TYPE_DELETE: 'service.location_type_delete',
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
  // インテグレーション操作。
  // NOTE: credential の値は監査ログにも一切残さない（有無・種別のみ記録する）
  INTEGRATION_CREATE: 'integration.create',
  // 認証情報を保存できず、作成した直後に取り消した
  INTEGRATION_CREATE_CANCEL: 'integration.create_cancel',
  INTEGRATION_DISCONNECT: 'integration.disconnect',
  INTEGRATION_RENAME: 'integration.rename',
  INTEGRATION_CONFIG_UPDATE: 'integration.config_update',
  INTEGRATION_CREDENTIAL_UPDATE: 'integration.credential_update',
  INTEGRATION_CREDENTIAL_DELETE: 'integration.credential_delete',
  // セルフインベントリ（管理レコード）の生成・ローテーション反映・解除
  //（spec-integration-credential-self-management.md §9）
  INTEGRATION_MANAGED_INVENTORY_CREATE: 'integration.managed_inventory_create',
  INTEGRATION_MANAGED_INVENTORY_UPDATE: 'integration.managed_inventory_update',
  INTEGRATION_MANAGED_INVENTORY_RELEASE: 'integration.managed_inventory_release',
  // 1Password の同期対象（候補の承認 / 却下・同期解除 / 再検討 / 行削除）。
  // 台帳への確定は必ずこの監査可能な操作を通る（spec-integration-1password.md §9）
  ONEPASSWORD_SYNC_TARGET_APPROVE: 'integration.onepassword.sync_target.approve',
  ONEPASSWORD_SYNC_TARGET_DISMISS: 'integration.onepassword.sync_target.dismiss',
  ONEPASSWORD_SYNC_TARGET_RESTORE: 'integration.onepassword.sync_target.restore',
  ONEPASSWORD_SYNC_TARGET_DELETE: 'integration.onepassword.sync_target.delete',
  // 対象（Credential / Location）の履歴に残す（spec-issue-tracker.md §8）
  ISSUE_LINK_CREATE: 'issue_link.create',
  ISSUE_LINK_END: 'issue_link.end',
  // 未紐付けの Location の情報を、Slack の DM で依頼する（spec-slack-app.md §3）
  INPUT_REQUEST_SEND: 'input_request.send',
  INPUT_REQUEST_DECLINE: 'input_request.decline',
  API_TOKEN_CREATE: 'api_token.create',
  API_TOKEN_REVOKE: 'api_token.revoke',
  // 漏洩したキーの取り込み。件数だけを残す（spec-leak-matching.md §6）
  LEAK_IMPORT: 'leak.import',
  LEAK_DISMISS: 'leak.dismiss',
  LEAK_DISMISS_CANCEL: 'leak.dismiss_cancel',
  ORGANIZATION_ALLOWED_DOMAINS_UPDATE: 'organization.allowed_domains_update',
  DEADLINE_DM_UPDATE: 'organization.deadline_dm_update',
  SLACK_NOTIFICATION_CHANNEL_UPDATE: 'organization.slack_notification_channel_update',
  // Chrome 拡張による半自動同期
  EXTENSION_SYNC_CREATE: 'extension_sync.create',
  EXTENSION_SYNC_UPDATE: 'extension_sync.update',
  EXTENSION_SYNC_DISAPPEARED: 'extension_sync.disappeared',
} as const

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS]
