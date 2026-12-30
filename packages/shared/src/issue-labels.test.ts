import { describe, expect, it } from 'vitest'
import { ISSUE_LABELS_MAX, issueLabelsError, parseIssueLabels } from './issue-labels'

describe('parseIssueLabels', () => {
  it('半角・全角の区切りで分け、空と重複を除く', () => {
    expect(parseIssueLabels(' security, team:platform、, good first issue ,Security')).toEqual([
      'security',
      'team:platform',
      'good first issue',
    ])
    expect(parseIssueLabels(' , ')).toEqual([])
  })
})

describe('issueLabelsError', () => {
  it('上限ちょうどまでは保存できる', () => {
    expect(issueLabelsError('github_issues', Array.from({ length: ISSUE_LABELS_MAX }, (_, i) => `l${i}`))).toBeNull()
    expect(issueLabelsError('github_issues', ['a'.repeat(50)])).toBeNull()
  })

  it.each([
    ['数が多い', Array.from({ length: ISSUE_LABELS_MAX + 1 }, (_, i) => `l${i}`), '個まで'],
    ['長い', ['a'.repeat(51)], '文字以内'],
    ['区切り文字を含む', ['a,b'], '使えない文字'],
    ['改行を含む', ['a\nb'], '使えない文字'],
    ['空', [''], '使えない文字'],
    ['前後に空白がある', [' a'], '使えない文字'],
  ])('%sラベルは保存できない', (_, labels, message) => {
    expect(issueLabelsError('github_issues', labels)).toContain(message)
  })
})
