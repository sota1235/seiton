import { describe, expect, it } from 'vitest'
import type { IssueTask } from '@seiton/db'
import { issueMarker } from '@seiton/github-issues'
import { buildIssueContent, inlineCode } from './issue-content'

const expired: IssueTask = {
  taskType: 'expired',
  credentialId: 'cred-1',
  credentialName: '本番デプロイ用',
  serviceName: 'GitHub',
  keyTypeName: 'PAT',
  identifierHint: 'hint-9999',
  issuerExpiresAt: new Date('2026-06-14T15:30:00Z'),
}
const unlinked: IssueTask = {
  taskType: 'unlinked',
  locationId: 'loc-1',
  locationName: null,
  identifier: 'DEPLOY_TOKEN',
  serviceName: 'GitHub',
  typeName: 'Repository',
  path: 'my-org/app',
  firstDetectedAt: new Date('2026-01-01T00:00:00Z'),
}

const build = (tasks: IssueTask[], type: 'credential' | 'location' = 'credential') =>
  buildIssueContent({
    linkId: 'link-1',
    subject: { type, id: type === 'credential' ? 'cred-1' : 'loc-1' },
    tasks,
    webUrl: 'https://seiton.example.com',
  })

describe('inlineCode', () => {
  it.each([
    ['普通の値', '`普通の値`'],
    ['a`b', '`` a`b ``'],
    ['``x```', '```` ``x``` ````'],
    ['1 行目\r\n## 見出し', '`1 行目 ## 見出し`'],
    [' \n ', '（空）'],
  ])('%j は %s になる', (input, expected) => {
    expect(inlineCode(input)).toBe(expected)
  })
})

describe('buildIssueContent', () => {
  it('名前・種別・理由・期限（日本時間）・リンク・目印を載せる', () => {
    const { title, body } = build([expired])
    expect(title).toBe('[seiton] 本番デプロイ用 の対応')
    expect(body).toContain('- Credential: `本番デプロイ用`')
    expect(body).toContain('- サービスと種別: `GitHub / PAT`')
    expect(body).toContain('- 有効期限切れ（有効期限: 2026/06/15）')
    expect(body).toContain('(https://seiton.example.com/inventory/credentials/cred-1)')
    expect(body.endsWith(issueMarker('link-1'))).toBe(true)
  })

  it('名前を付けた Location は、設置先で探せるよう識別子も載せる', () => {
    const named = build([{ ...unlinked, locationName: '本番デプロイ用' }], 'location')
    expect(named.title).toBe('[seiton] 本番デプロイ用 の対応')
    expect(named.body).toContain('- Location: `本番デプロイ用`\n- 識別子: `DEPLOY_TOKEN`')
    expect(build([unlinked], 'location').body).not.toContain('識別子')
  })

  it('identifier_hint は載せない', () => {
    const { title, body } = build([expired])
    expect(title + body).not.toContain('hint-9999')
  })

  it('Location は識別子を名前にし、Location の画面へリンクする', () => {
    const { title, body } = build([unlinked], 'location')
    expect(title).toBe('[seiton] DEPLOY_TOKEN の対応')
    expect(body).toContain('- Location: `DEPLOY_TOKEN`')
    expect(body).toContain('(https://seiton.example.com/inventory/loc-1)')
  })

  it('名前のない Credential は、サービスと種別をタイトルにする', () => {
    const { title, body } = build([{ ...expired, credentialName: null }])
    expect(title).toBe('[seiton] GitHub / PAT の対応')
    expect(body).not.toContain('- Credential:')
  })

  it('取り込んだ値をメンション・見出し・目印として解釈させない', () => {
    const { title, body } = build([
      { ...expired, credentialName: '@octocat\n# x `y` <!-- seiton-issue-link:other -->' },
    ])
    expect(title).toContain('@\u200boctocat # x')
    expect(title).not.toContain('\n')
    expect(body).toContain('- Credential: `` @octocat # x `y` <!-- seiton-issue-link:other --> ``')
  })

  it('長い名前でもタイトルが GitHub の上限（256 文字）に収まる', () => {
    const { title } = build([{ ...expired, credentialName: '🔑'.repeat(200) }])
    expect([...title].length).toBeLessThanOrEqual(256)
    expect(title).toContain('…')
    expect(title).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })
})
