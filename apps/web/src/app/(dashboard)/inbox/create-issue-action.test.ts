import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IssueLinkSummary } from '@seiton/db'
import type { TaskItem } from './components/task-row'
import { createIssueAction } from './create-issue-action'
import { groupTaskTargets } from './task-targets'

const credential = { credentialName: 'ci', serviceName: 'AWS', keyTypeName: 'IAM Access Key', identifierHint: null }
const noteUnattached = (credentialId: string): TaskItem => ({
  ...credential, taskType: 'note_unattached', credentialId, createdAt: '2026-01-01T00:00:00Z',
})
const revokePending = (credentialId: string): TaskItem => ({ ...credential, taskType: 'revoke_pending', credentialId, createdAt: '2026-01-01T00:00:00Z' })
const notConnected: TaskItem = { taskType: 'leaked', state: 'not_connected', serviceName: 'AWS', keyCount: 2 }

const link = { id: 'link-1' } as IssueLinkSummary

function setup(tasks: TaskItem[], issueLink: IssueLinkSummary | null = null) {
  const onCreated = vi.fn()
  const action = createIssueAction({ issueLinkOf: () => issueLink, onCreated })
  const targets = [...groupTaskTargets(tasks).values()]
  return { action, onCreated, targets, run: () => action.run(targets[0]!) }
}

describe('groupTaskTargets', () => {
  it('同じ対象の行をまとめ、台帳に対象がない行は除く', () => {
    const targets = groupTaskTargets([revokePending('c1'), notConnected, noteUnattached('c2'), noteUnattached('c1')])
    expect([...targets].map(([key, { tasks }]) => [key, tasks.length])).toEqual([
      ['credential:c1', 2],
      ['credential:c2', 1],
    ])
  })
})

describe('createIssueAction', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('Issue を作れる行を選び、作れる行がなければ対象にしない', () => {
    const { action, targets } = setup([noteUnattached('c1'), revokePending('c1'), noteUnattached('c2')])
    expect(targets.map(action.rowKeyOf)).toEqual(['revoke_pending-c1', null])
  })

  it('Issue がすでにあれば対象にしない', () => {
    const { action, targets } = setup([revokePending('c1')], link)
    expect(targets.map(action.rowKeyOf)).toEqual([null])
  })

  it.each([
    [400, 'halt'],
    [404, 'failed'],
    [409, 'failed'],
    [429, 'halt'],
    [502, 'halt'],
  ])('%d で失敗したら %s とし、理由を渡す', async (status, expected) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: '理由' }, { status })))
    const { run, onCreated } = setup([revokePending('c1')])
    expect(await run()).toEqual({ status: expected, message: '理由' })
    expect(onCreated).not.toHaveBeenCalled()
  })

  it('通信できなければ残りを止める', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network') }))
    const { run } = setup([revokePending('c1')])
    expect(await run()).toMatchObject({ status: 'halt' })
  })
})
