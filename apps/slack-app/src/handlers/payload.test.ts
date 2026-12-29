import { describe, expect, it } from 'vitest'
import { parseInputRequestPayload } from './payload'

describe('parseInputRequestPayload', () => {
  it('Location の ID だけを取り出す', () => {
    expect(parseInputRequestPayload(JSON.stringify({ locationId: 'loc-1', cachedTeams: [] }))).toEqual({
      locationId: 'loc-1',
    })
  })

  it.each(['{}', '{"locationId":""}', '{"locationId":1}', '[]', 'null', '"string"', 'not json'])(
    '%s は null を返す',
    (raw) => {
      expect(parseInputRequestPayload(raw)).toBeNull()
    },
  )
})
