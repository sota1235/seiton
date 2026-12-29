import { describe, expect, it } from 'vitest'
import { credentialLeakGuidance, leakPlaceUrl } from './leak'

const place = {
  repository: 'owner/repo',
  repositoryHost: 'github.com' as string | null,
  path: 'config/本番 #1?.env',
  line: 12,
  commitSha: 'a'.repeat(40),
}

describe('leakPlaceUrl', () => {
  it('コミット時点のファイルの行を開く。パスの記号は URL の区切りにしない', () => {
    expect(leakPlaceUrl(place)).toBe(
      `https://github.com/owner/repo/blob/${place.commitSha}/config/${encodeURIComponent('本番 #1?.env')}#L12`,
    )
  })

  it('GitLab は書式が違う', () => {
    expect(leakPlaceUrl({ ...place, repositoryHost: 'gitlab.com', repository: 'a/b/c', path: 'x' })).toBe(
      `https://gitlab.com/a/b/c/-/blob/${place.commitSha}/x#L12`,
    )
  })

  it.each([null, 'git.example.com', 'constructor'])('ホストが %s なら、誤った場所へのリンクを作らない', (repositoryHost) => {
    expect(leakPlaceUrl({ ...place, repositoryHost })).toBeNull()
  })
})

describe('credentialLeakGuidance', () => {
  const leak = { state: 'active', isSynced: true, serviceName: 'AWS' } as const

  it('使われている場所があるときだけ、差し替えを促す', () => {
    expect(credentialLeakGuidance(leak, true)).toContain('Location のキーを差し替えて')
    expect(credentialLeakGuidance(leak, false)).not.toContain('Location')
  })

  it('発行元と同期していなければ、アーカイブするまでタスクが残ることを伝える', () => {
    const text = credentialLeakGuidance({ ...leak, isSynced: false }, false)
    expect(text).not.toContain('今も使える')
    expect(text).toContain('アーカイブするとタスクから消えます')
  })
})
