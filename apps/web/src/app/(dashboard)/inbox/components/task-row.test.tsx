import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TaskRow, type TaskItem } from './task-row'

const NOW = new Date('2026-06-15T12:00:00Z')

const rotationDue: TaskItem = {
  taskType: 'rotation_due',
  credentialId: 'cred-1',
  credentialName: '本番デプロイ用',
  serviceName: 'GitHub',
  keyTypeName: 'PAT',
  lastRotatedAt: '2026-03-01T12:00:00Z',
  rotationPeriodDays: 90,
  createdAt: '2025-01-01T00:00:00Z',
}

const expired: TaskItem = {
  taskType: 'expired',
  credentialId: 'cred-2',
  credentialName: null,
  serviceName: 'Google Cloud',
  keyTypeName: 'API Key',
  identifierHint: 'abcd',
  issuerExpiresAt: '2026-06-15T09:00:00Z',
}

const render = (task: TaskItem, showType = true) =>
  renderToStaticMarkup(<TaskRow task={task} showType={showType} />)

describe('TaskRow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('ローテーションは、最後のローテーションから間隔を足した期日と超過日数を出す', () => {
    // 3/1 + 90 日 = 5/30。6/15 は 16 日後
    expect(render(rotationDue)).toContain('2026/05/30（16 日超過）')
  })

  it('一度もローテーションしていなければ、登録日から数える', () => {
    expect(render({ ...rotationDue, lastRotatedAt: null, createdAt: '2026-03-02T12:00:00Z' })).toContain(
      '2026/05/31（15 日超過）',
    )
  })

  it('期限を過ぎて 1 日たっていないものは「0 日超過」にしない', () => {
    expect(render(expired)).toContain('（1 日未満の超過）')
  })

  it('名前がない Credential は、サービスと種別を見出しにして重ねて出さない', () => {
    const html = render(expired)
    expect(html.split('Google Cloud / API Key')).toHaveLength(2)
    expect(html).toContain('••••abcd')
  })

  it('種別のバッジは showType のときだけ出す', () => {
    expect(render(expired, true)).toContain('有効期限切れ')
    expect(render(expired, false)).not.toContain('有効期限切れ')
  })

  describe('漏洩', () => {
    const summary = {
      taskType: 'leaked' as const,
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: 'AKIAXXXXXXXXXXXXWXYZ',
      isDismissed: false,
      placeCount: 3,
      repository: 'owner/repo',
      detectedAt: '2026-06-10T00:00:00Z',
    }
    const leaked = {
      ...summary,
      state: 'active' as const,
      credentialId: 'cred-9',
      credentialName: 'ci-deploy',
      isSynced: true,
    }
    const unregistered: TaskItem = { ...summary, state: 'unregistered', leakId: 'leak-1' }

    it('Credential の詳細へのリンクと、見つかった場所の数を出し、ID は末尾だけにする', () => {
      const html = render(leaked)
      expect(html).toContain('href="/inventory/credentials/cred-9"')
      expect(html).toContain('owner/repo ほか 2 箇所')
      expect(html).toContain('••••WXYZ')
      expect(html).not.toContain('AKIAXXXX')
      expect(html).toContain('今も使えるキーです')
    })

    it('発行元と同期していなければ、今も使えるとは断定しない', () => {
      const html = render({ ...leaked, isSynced: false })
      expect(html).not.toContain('今も使える')
      expect(html).toContain('アーカイブしてください')
    })

    it('台帳にないキーは、専用の詳細へ移動し、Issue は作れない', () => {
      const html = renderToStaticMarkup(<TaskRow task={unregistered} showType={false} canManageIssues />)
      expect(html).toContain('href="/inbox/leaks/leak-1"')
      expect(html).toContain('台帳になし')
      expect(html).not.toContain('Issue を作成')
    })

    it('対応不要にしたものは、状態と案内の代わりに対応不要と示す', () => {
      const html = renderToStaticMarkup(
        <TaskRow task={{ ...leaked, state: 'inactive', isDismissed: true }} showType={false} canManageIssues />,
      )
      expect(html).toContain('対応不要')
      expect(html).not.toContain('無効化済み')
      expect(html).not.toContain('有効に戻せる')
      expect(html).not.toContain('Issue を作成')
    })

    it('対応不要にしても、作成済みの Issue は開けるようにしておく', () => {
      const html = renderToStaticMarkup(
        <TaskRow
          task={{ ...leaked, isDismissed: true }}
          showType={false}
          issueLink={{
            id: 'link-1', subjectType: 'credential', subjectId: 'cred-9', number: '7', url: 'https://example.com/7',
            status: 'open', assignee: null,
          }}
        />,
      )
      expect(html).toContain('Issue #7')
    })

    it('照合できないキーは件数をまとめ、接続を案内する', () => {
      const html = render({ taskType: 'leaked', state: 'not_connected', serviceName: 'AWS', keyCount: 3 })
      expect(html).toContain('AWS のキー 3 件を台帳と照合できません')
      expect(html).toContain('href="/integrations"')
    })
  })

  describe('Issue', () => {
    const issueLink = {
      id: 'link-1',
      subjectType: 'credential',
      subjectId: 'cred-1',
      number: '12',
      url: 'https://github.com/my-org/tasks/issues/12',
      status: 'open',
      assignee: null,
    } as const
    const noteUnattached: TaskItem = {
      taskType: 'note_unattached',
      credentialId: 'cred-3',
      credentialName: null,
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: null,
      createdAt: '2026-02-01T00:00:00Z',
    }
    const html = (props: Partial<React.ComponentProps<typeof TaskRow>>) =>
      renderToStaticMarkup(<TaskRow task={rotationDue} showType {...props} />)

    it('操作できる人にだけ「Issue を作成」を出す', () => {
      expect(html({ canManageIssues: true })).toContain('Issue を作成')
      expect(html({ canManageIssues: false })).not.toContain('Issue を作成')
    })

    it('紐付けがあれば番号のリンクを出し、解除は操作できる人にだけ出す', () => {
      const editable = html({ canManageIssues: true, issueLink })
      expect(editable).toContain('Issue #12')
      expect(editable).toContain(issueLink.url)
      expect(editable).toContain('Issue の紐付けを解除')
      expect(editable).not.toContain('Issue を作成')

      const readOnly = html({ canManageIssues: false, issueLink })
      expect(readOnly).toContain('Issue #12')
      expect(readOnly).not.toContain('Issue の紐付けを解除')
    })

    it('担当者がいれば出し、開いている間は説明を出さない', () => {
      const open = html({ issueLink: { ...issueLink, assignee: 'alice' } })
      expect(open).toContain('Issue の担当者: alice')
      expect(open).not.toContain('まだ解消を確認できていません')
      expect(html({ issueLink })).not.toContain('Issue の担当者')
    })

    it('Issue が完了・確認できないときは、タスクが残っている理由を出す', () => {
      expect(html({ issueLink: { ...issueLink, status: 'closed' } })).toContain('まだ解消を確認できていません')
      expect(html({ issueLink: { ...issueLink, status: 'unavailable' } })).toContain('Issue を確認できません')
    })

    it('Note 未紐付けからは Issue を作れない', () => {
      expect(html({ task: noteUnattached, canManageIssues: true })).not.toContain('Issue を作成')
    })
  })

  describe('発行元で失効', () => {
    const issuerDead: Extract<TaskItem, { taskType: 'issuer_dead' }> = {
      taskType: 'issuer_dead',
      credentialId: 'cred-3',
      credentialName: 'ci-deploy',
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: 'abcd',
      issuerStatus: 'inactive',
      activeLocationCount: 0,
    }

    it('無効化されただけのキーは、アーカイブの前に発行元での削除を促す', () => {
      expect(render(issuerDead)).toContain('使わないなら、発行元で削除してからアーカイブしてください')
      expect(render({ ...issuerDead, activeLocationCount: 2 })).toContain(
        '使わないなら、設置先 2 箇所から取り除き、発行元で削除してからアーカイブしてください',
      )
    })

    it('元に戻せない失効では、そのままアーカイブを促す', () => {
      expect(render({ ...issuerDead, issuerStatus: 'expired' })).toContain('アーカイブして棚卸しから外せます')
      expect(render({ ...issuerDead, issuerStatus: 'expired', activeLocationCount: 2 })).toContain(
        '設置先 2 箇所から取り除き、アーカイブしてください',
      )
    })
  })
})
