import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEMO_NO_EXTERNAL_MESSAGE, DEMO_READ_ONLY_MESSAGE, decideDemoRequest, findDemoModeProblem, isDemoMode } from './demo-mode'

afterEach(() => vi.unstubAllEnvs())

describe('isDemoMode', () => {
  it.each([
    ['true', true],
    ['false', false],
    ['1', false],
    ['', false],
  ])('DEMO_MODE=%j なら %s', (value, expected) => {
    vi.stubEnv('DEMO_MODE', value)
    expect(isDemoMode()).toBe(expected)
  })
})

describe('decideDemoRequest', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s は、どのパスでも拒否する', (method) => {
    for (const path of ['/api/teams', '/api/cli/auth/exchange', '/inbox']) {
      expect(decideDemoRequest(method, path)).toEqual({ type: 'reject', message: DEMO_READ_ONLY_MESSAGE })
    }
  })

  it('画面と API の閲覧は通す', () => {
    expect(decideDemoRequest('GET', '/inventory')).toEqual({ type: 'allow' })
    expect(decideDemoRequest('GET', '/api/tasks')).toEqual({ type: 'allow' })
    expect(decideDemoRequest('HEAD', '/api/teams')).toEqual({ type: 'allow' })
  })

  it('閲覧でも、外部サービスを呼ぶ API と Internal API は拒否する', () => {
    for (const path of ['/api/teams/sync-github', '/api/internal/teams']) {
      expect(decideDemoRequest('GET', path)).toEqual({ type: 'reject', message: DEMO_NO_EXTERNAL_MESSAGE })
    }
  })

  it('ログイン画面は出さず、最初の画面に移す', () => {
    expect(decideDemoRequest('GET', '/login')).toEqual({ type: 'redirect', path: '/inbox' })
  })
})

describe('findDemoModeProblem', () => {
  it('デモの組織だけがある DB なら起動できる', () => {
    expect(findDemoModeProblem(['demo-org'], {})).toBeNull()
  })

  it.each([[[]], [['real-org']], [['demo-org', 'real-org']]])('組織が %j の DB では起動できない', (ids) => {
    expect(findDemoModeProblem(ids, {})).toContain('デモ用ではありません')
  })

  it('外部サービスの鍵があれば起動できない', () => {
    expect(findDemoModeProblem(['demo-org'], { SLACK_BOT_TOKEN: 'xoxb-test' })).toContain('SLACK_BOT_TOKEN')
  })
})
