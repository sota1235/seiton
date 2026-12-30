import { AUDIT_ACTIONS, RESOURCE_TYPES } from '@seiton/db/constants'
import { describe, expect, it } from 'vitest'
import {
  auditActionLabel,
  auditActorLabel,
  auditChanges,
  collectAuditReferences,
  type AuditLogEntry,
} from './audit-log-format'

function entry(overrides: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: 'log-1',
    actorType: 'user',
    actorId: 'user-1',
    action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: 'cred-1',
    before: null,
    after: null,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('auditChanges', () => {
  it('漏洩を対応不要にした理由は、画面の文言で返す', () => {
    const log = entry({
      action: AUDIT_ACTIONS.LEAK_DISMISS,
      after: { dismissalReason: 'test', dismissalNote: '見本' },
    })
    expect(auditActionLabel(log)).toBe('漏洩を対応不要に変更')
    expect(auditChanges(log)).toEqual([
      { label: '理由', value: 'テスト用・見本のキー' },
      { label: 'メモ', value: '見本' },
    ])
  })

  it('キーの引き継ぎは、どちらのキーの履歴かで文言を変え、相手のキーを出す', () => {
    const references = { old: '古いキー', new: '新しいキー' }
    const onOld = entry({ action: AUDIT_ACTIONS.CREDENTIAL_REPLACE, after: { replacedByCredentialId: 'new' }, references })
    const onNew = entry({ action: AUDIT_ACTIONS.CREDENTIAL_REPLACE, after: { replacesCredentialId: 'old' }, references })
    expect(auditActionLabel(onOld)).toBe('新しいキーに引き継ぎ')
    expect(auditChanges(onOld)).toEqual([{ label: '入れ替え先', value: '新しいキー' }])
    expect(auditActionLabel(onNew)).toBe('古いキーから引き継ぎ')
    expect(auditChanges(onNew)).toEqual([{ label: '入れ替え元', value: '古いキー' }])
  })

  it('ID を名前に置き換え、画面の項目名で返す', () => {
    const log = entry({
      action: AUDIT_ACTIONS.CREDENTIAL_CREATE,
      after: { serviceId: 'svc-1', keyTypeId: 'kt-1', adminUserIds: ['user-1', 'user-2'] },
      references: { 'svc-1': 'Datadog', 'kt-1': 'API Key', 'user-1': '山田太郎', 'user-2': '鈴木花子' },
    })
    expect(auditChanges(log)).toEqual([
      { label: 'サービス', value: 'Datadog' },
      { label: 'キータイプ', value: 'API Key' },
      { label: '管理者', value: '山田太郎、鈴木花子' },
    ])
  })

  it('名前を引けない ID は、ID を出さずに削除済みと示す', () => {
    const log = entry({ action: AUDIT_ACTIONS.NHI_LINK_CREATE, after: { credentialId: 'c', locationId: 'loc-1' } })
    expect(auditChanges(log)).toEqual([{ label: 'Location', value: '（削除済み）' }])
  })

  it('値が変わっていない項目は出さず、空にした項目は未設定と示す', () => {
    const log = entry({
      before: { name: '旧', serviceId: 'svc-1', purpose: 'CI', ownerTeamId: null },
      after: { name: null, serviceId: 'svc-1', purpose: 'CD', ownerTeamId: null },
    })
    expect(auditChanges(log)).toEqual([
      { label: '名前', value: '未設定' },
      { label: '用途', value: 'CD' },
    ])
  })

  it('変更後の値がない操作では、変更前の値を出す', () => {
    const log = entry({
      action: AUDIT_ACTIONS.NOTE_CREDENTIAL_REMOVE,
      before: { noteId: 'note-1', noteTitle: '決済' },
    })
    expect(auditChanges(log)).toEqual([{ label: 'ノート', value: '決済' }])
  })

  it('値の種類に応じて整形し、決まった順に並べ、画面に項目のないキーは出さない', () => {
    const log = entry({
      after: {
        sensitivityLevel: 'high',
        permissions: { source: 'manual', freeText: 'repo' },
        body: '長い本文',
        constructor: 'x',
        systemKey: 'managed',
      },
    })
    expect(auditChanges(log)).toEqual([
      { label: '権限', value: 'repo' },
      { label: '機密レベル', value: 'High' },
      { label: 'メモ', value: '変更あり' },
    ])
  })

  it('アクション名と重複する状態は出さない', () => {
    const values = { before: { status: 'active' }, after: { status: 'archived' } }
    expect(auditChanges(entry({ action: AUDIT_ACTIONS.CREDENTIAL_ARCHIVE, ...values }))).toEqual([])
    expect(
      auditChanges(entry({ action: AUDIT_ACTIONS.NOTE_UPDATE, resourceType: RESOURCE_TYPES.NOTE, ...values })),
    ).toEqual([{ label: '状態', value: 'アーカイブ済み' }])
  })

  it('ノートのチームは、ノートの画面の項目名で出す', () => {
    const log = entry({
      resourceType: RESOURCE_TYPES.NOTE,
      after: { ownerTeamId: 'team-1' },
      references: { 'team-1': 'Platform' },
    })
    expect(auditChanges(log)).toEqual([{ label: '管理チーム', value: 'Platform' }])
  })
})

describe('多数の ID を含む項目', () => {
  it('先頭の 5 件だけ名前を引いて表示し、残りは件数で示す', () => {
    const credentialIds = Array.from({ length: 7 }, (_, i) => `c${i}`)
    const log = entry({
      action: AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD,
      after: { credentialIds },
      references: Object.fromEntries(credentialIds.map((id) => [id, id.toUpperCase()])),
    })
    expect(auditChanges(log)).toEqual([{ label: 'Credential', value: 'C0、C1、C2、C3、C4 ほか 2 件' }])
    expect(collectAuditReferences(log)).toHaveLength(5)
  })
})

describe('接続の変更履歴', () => {
  const integrationEntry = (overrides: Partial<AuditLogEntry>) =>
    entry({ resourceType: RESOURCE_TYPES.INTEGRATION, action: AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE, ...overrides })

  it('接続したときの設定を、画面の項目名と文言で返す', () => {
    expect(auditChanges(integrationEntry({
      after: {
        type: 'gcp',
        displayName: '本番',
        config: { gcpAuthMethod: 'impersonation', projectId: 'p-1', gcpOrganizationId: null, unknownKey: 'x' },
      },
    }))).toEqual([
      { label: '表示名', value: '本番' },
      { label: '種別', value: 'Google Cloud' },
      { label: '認証方式', value: 'キーレス' },
      { label: 'Project ID', value: 'p-1' },
    ])
  })

  it('設定の変更は、変わった項目だけを返す', () => {
    expect(auditChanges(integrationEntry({
      before: { config: { roleArn: 'arn:1', regions: ['us-east-1'], teamLabelKey: 'team' } },
      after: { config: { roleArn: 'arn:1', regions: 'all', teamLabelKey: null } },
    }))).toEqual([
      { label: 'リージョン', value: 'すべてのリージョン' },
      { label: 'チームのラベル', value: '未設定' },
    ])
    expect(auditChanges(integrationEntry({ after: { config: { regions: ['us-east-1', 'eu-west-1'] } } })))
      .toEqual([{ label: 'リージョン', value: 'us-east-1, eu-west-1' }])
  })

  it('Issue のラベルは、チームごとに並べる', () => {
    const rules = [{ team: 'Platform', labels: ['security', 'team:platform'] }, { team: null, labels: ['security'] }]
    expect(auditChanges(integrationEntry({
      before: { config: { issueRules: [] } }, after: { config: { issueRules: rules } },
    }))).toEqual([
      { label: 'Issue のラベル', value: 'Platform: security, team:platform、それ以外: security' },
    ])
    expect(auditChanges(integrationEntry({
      before: { config: { issueRules: rules } }, after: { config: { issueRules: [] } },
    }))).toEqual([{ label: 'Issue のラベル', value: '未設定' }])
  })

  it('Devin の組織が空なら、未設定ではなく Enterprise 全体と示す', () => {
    const expected = [{ label: 'スキャン範囲', value: 'Enterprise 全体' }]
    expect(auditChanges(integrationEntry({ after: { config: { devinOrganizationId: null } } }))).toEqual(expected)
    expect(auditChanges(integrationEntry({
      before: { devinOrganizationId: 'org-x' }, after: { devinOrganizationId: null },
    }))).toEqual(expected)
    expect(auditChanges(integrationEntry({
      before: { config: { devinOrganizationId: null } }, after: { config: { devinOrganizationId: null } },
    }))).toEqual([])
  })

  it('切断は、検出データの扱いと削除した数を返す', () => {
    const log = (after: Record<string, unknown>) =>
      auditChanges(integrationEntry({ action: AUDIT_ACTIONS.INTEGRATION_DISCONNECT, before: { displayName: 'x' }, after }))
    expect(log({ deleteAssociatedData: false, status: 'disconnected' })).toEqual([{ label: '検出データ', value: '保持' }])
    expect(log({ deleteAssociatedData: true, deletedCredentials: 3, deletedLocations: 0 })).toEqual([
      { label: '検出データ', value: '削除' },
      { label: '削除した Credential の数', value: '3' },
      { label: '削除した Location の数', value: '0' },
    ])
  })

  it('同期対象は名前で並べ、却下と同期の解除を区別する', () => {
    const target = (status: string, itemTitle: string) => ({ id: itemTitle, status, vaultName: 'V', itemTitle })
    const dismiss = (...statuses: string[]) => integrationEntry({
      action: AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DISMISS,
      before: { targets: statuses.map((status, i) => ({ id: `${i}`, status })) },
      after: { targets: statuses.map((_, i) => target('dismissed', `I${i}`)) },
    })
    expect(auditActionLabel(dismiss('pending'))).toBe('同期候補を却下')
    expect(auditActionLabel(dismiss('approved'))).toBe('同期を解除')
    expect(auditActionLabel(dismiss('approved', 'pending'))).toBe('同期の解除と、同期候補の却下')
    expect(auditChanges(dismiss('pending', 'pending'))).toEqual([{ label: 'アイテム', value: 'V / I0、V / I1' }])
    expect(auditChanges(dismiss(...Array<string>(6).fill('pending')))[0]!.value).toBe(
      'V / I0、V / I1、V / I2、V / I3、V / I4 ほか 1 件',
    )
  })

  it('Credential の名前は、接続の履歴のときだけ引く', () => {
    const after = { credentialId: 'cred-1' }
    expect(collectAuditReferences({ resourceType: RESOURCE_TYPES.INTEGRATION, before: null, after }))
      .toEqual([{ kind: 'credential', id: 'cred-1' }])
    expect(collectAuditReferences({ resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL, before: null, after })).toEqual([])
  })
})

describe('auditActorLabel', () => {
  it.each([
    [{ actorType: 'user', actorName: '山田太郎' }, '山田太郎'],
    [{ actorType: 'user', actorName: null }, 'ユーザー'],
    [{ actorType: 'api_token', actorName: '山田太郎', apiTokenName: 'laptop' }, '山田太郎 CLI（laptop）'],
    [{ actorType: 'api_token', actorName: null, apiTokenName: null }, 'CLI'],
    [{ actorType: 'slack_user', actorName: null }, 'Slack ユーザー'],
    [{ actorType: 'system', actorId: null }, 'システム'],
  ])('%o は %s', (overrides, expected) => {
    expect(auditActorLabel(entry(overrides))).toBe(expected)
  })
})

describe('auditActionLabel', () => {
  it('Issue の同期が終わった理由を区別する', () => {
    const label = (before: Record<string, unknown>) =>
      auditActionLabel(entry({ action: AUDIT_ACTIONS.ISSUE_LINK_END, before }))
    expect(label({ endReason: 'unlinked' })).toBe('Issue の紐付けを解除')
    expect(label({ endReason: 'resolved', isIssueClosed: true })).toBe('解消を確認し、Issue を閉じた')
    expect(label({ endReason: 'resolved', isIssueClosed: false })).toBe('解消を確認し、Issue の同期を終了')
  })

  it('ノートへの追加は、どちらの履歴かで文言を変える', () => {
    const action = AUDIT_ACTIONS.NOTE_CREDENTIAL_ADD
    expect(auditActionLabel(entry({ action }))).toBe('ノートに追加')
    expect(auditActionLabel(entry({ action, resourceType: RESOURCE_TYPES.NOTE }))).toBe('Credential を追加')
  })

  it('履歴画面に出るアクションには、すべて表示名がある', () => {
    const shown = Object.values(AUDIT_ACTIONS).filter((action) =>
      /^(credential|integration|enrichment|nhi_link|location|credential_admin|location_admin|note|note_credential|note_admin)\./.test(action),
    )
    const unlabeled = shown.filter((action) => auditActionLabel(entry({ action })) === action)
    // ノートを削除すると履歴ごと開けなくなるため、表示名を持たない
    expect(unlabeled).toEqual([AUDIT_ACTIONS.NOTE_DELETE])
  })
})

describe('collectAuditReferences', () => {
  it('before / after の ID を種類ごとに集め、文字列でない値は無視する', () => {
    expect(
      collectAuditReferences({
        before: { ownerTeamId: null, serviceId: 'svc-1' },
        after: { adminUserIds: ['user-1', 3], name: 'x' },
      }),
    ).toEqual([
      { kind: 'service', id: 'svc-1' },
      { kind: 'user', id: 'user-1' },
    ])
  })
})
