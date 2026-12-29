import { describe, expect, it } from 'vitest'
import { isSlackMember } from './slack-member'

describe('isSlackMember', () => {
  it.each([
    ['同じワークスペースの人', { team_id: 'T1' }, true],
    ['Enterprise Grid で、App のワークスペースにもいる人', { team_id: 'T2', enterprise_user: { teams: ['T1'] } }, true],
    ['ほかのワークスペースの人', { team_id: 'T2' }, false],
    ['退職者', { team_id: 'T1', deleted: true }, false],
    ['bot', { team_id: 'T1', is_bot: true }, false],
    ['ゲスト', { team_id: 'T1', is_restricted: true }, false],
    ['シングルチャンネルゲスト', { team_id: 'T1', is_ultra_restricted: true }, false],
  ])('%s → %s', (_, user, expected) => {
    expect(isSlackMember(user, 'T1')).toBe(expected)
  })
})
