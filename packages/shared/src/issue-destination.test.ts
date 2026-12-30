import { describe, expect, it } from 'vitest'
import { issueDestinationOf } from './issue-destination'

describe('issueDestinationOf', () => {
  it('GitHub Issues は、作成先のリポジトリとその URL を返す', () => {
    expect(issueDestinationOf('github_issues', { appId: '1', issueRepository: 'my-org/tasks' })).toEqual({
      name: 'my-org/tasks',
      url: 'https://github.com/my-org/tasks',
    })
  })

  it.each([[{}], [{ issueRepository: '' }], [{ issueRepository: 1 }], [null]])('決まっていなければ null を返す（%j）', (config) => {
    expect(issueDestinationOf('github_issues', config)).toBeNull()
  })
})
