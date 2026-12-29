import { describe, it, expect } from 'vitest'
import { assertValidActor, isHumanActor, InvalidActorError, type Actor } from './actor'

const SYSTEM_ACTOR: Actor = { actorType: 'system', actorId: null }
const asActor = (value: unknown) => value as Actor

describe('assertValidActor', () => {
  it('user / slack_user / system / api_token の正しい形を受け入れる', () => {
    const valid: Actor[] = [
      { actorType: 'user', actorId: 'user-1' },
      { actorType: 'slack_user', actorId: 'user-1' },
      { actorType: 'slack_user', actorId: null },
      SYSTEM_ACTOR,
      { actorType: 'api_token', actorId: 'user-1', apiTokenId: 'token-1' },
    ]
    for (const actor of valid) {
      expect(() => assertValidActor(actor)).not.toThrow()
    }
  })

  it('api_token に apiTokenId が無ければ InvalidActorError', () => {
    expect(() => assertValidActor(asActor({ actorType: 'api_token', actorId: 'user-1' }))).toThrow(InvalidActorError)
    expect(() =>
      assertValidActor(asActor({ actorType: 'api_token', actorId: 'user-1', apiTokenId: '' })),
    ).toThrow(InvalidActorError)
  })

  it('api_token に actorId（ユーザー ID）が無ければ InvalidActorError', () => {
    expect(() =>
      assertValidActor(asActor({ actorType: 'api_token', actorId: null, apiTokenId: 'token-1' })),
    ).toThrow(InvalidActorError)
  })

  it('api_token 以外に apiTokenId が混入していれば InvalidActorError', () => {
    expect(() =>
      assertValidActor(asActor({ actorType: 'user', actorId: 'user-1', apiTokenId: 'token-1' })),
    ).toThrow(InvalidActorError)
    expect(() =>
      assertValidActor(asActor({ actorType: 'system', actorId: null, apiTokenId: 'token-1' })),
    ).toThrow(InvalidActorError)
  })

  it('user に actorId が無ければ / system に actorId があれば InvalidActorError', () => {
    expect(() => assertValidActor(asActor({ actorType: 'user', actorId: '' }))).toThrow(InvalidActorError)
    expect(() => assertValidActor(asActor({ actorType: 'system', actorId: 'x' }))).toThrow(InvalidActorError)
  })

  it('slack_user の actorId が空文字なら InvalidActorError（null は許容）', () => {
    expect(() => assertValidActor(asActor({ actorType: 'slack_user', actorId: '' }))).toThrow(InvalidActorError)
    expect(() => assertValidActor({ actorType: 'slack_user', actorId: null })).not.toThrow()
  })

  it('未知の actorType は InvalidActorError', () => {
    expect(() => assertValidActor(asActor({ actorType: 'robot', actorId: null }))).toThrow(InvalidActorError)
  })
})

describe('isHumanActor', () => {
  it('user と api_token を人間の操作として扱う', () => {
    expect(isHumanActor({ actorType: 'user', actorId: 'user-1' })).toBe(true)
    expect(isHumanActor({ actorType: 'api_token', actorId: 'user-1', apiTokenId: 'token-1' })).toBe(true)
    expect(isHumanActor({ actorType: 'slack_user', actorId: 'user-1' })).toBe(false)
    expect(isHumanActor(SYSTEM_ACTOR)).toBe(false)
  })
})
