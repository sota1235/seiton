import { describe, it, expect } from 'vitest'
import {
  parseEnrichmentActionValue,
  parseEnrichmentModalMetadata,
  parseReassignModalMetadata,
} from './payload'

describe('parseEnrichmentActionValue', () => {
  it('正しい形の JSON をパースする', () => {
    const raw = JSON.stringify({ locationId: 'loc-1' })

    expect(parseEnrichmentActionValue(raw)).toEqual({ locationId: 'loc-1' })
  })

  it('Location の ID 以外の値が入っていても、ID だけを取り出す', () => {
    // 以前の DM のボタンには inboxItemId も入っていた。以後の処理には渡さない
    const raw = JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1', organizationId: 'org-x' })

    expect(parseEnrichmentActionValue(raw)).toEqual({ locationId: 'loc-1' })
  })

  it('JSON として不正な文字列は null を返す', () => {
    expect(parseEnrichmentActionValue('not json')).toBeNull()
  })

  it('locationId が欠けている場合は null を返す', () => {
    expect(parseEnrichmentActionValue(JSON.stringify({ inboxItemId: 'inbox-1' }))).toBeNull()
    expect(parseEnrichmentActionValue('{}')).toBeNull()
  })

  it('locationId が空文字の場合は null を返す', () => {
    expect(parseEnrichmentActionValue(JSON.stringify({ locationId: '' }))).toBeNull()
  })

  it('locationId が文字列以外の場合は null を返す', () => {
    expect(parseEnrichmentActionValue(JSON.stringify({ locationId: 123 }))).toBeNull()
    expect(parseEnrichmentActionValue(JSON.stringify({ locationId: ['loc-1'] }))).toBeNull()
    expect(parseEnrichmentActionValue(JSON.stringify({ locationId: null }))).toBeNull()
  })

  it('配列や null は null を返す', () => {
    expect(parseEnrichmentActionValue('[]')).toBeNull()
    expect(parseEnrichmentActionValue('null')).toBeNull()
    expect(parseEnrichmentActionValue('"string"')).toBeNull()
  })
})

describe('parseEnrichmentModalMetadata', () => {
  it('正しい形の JSON をパースする', () => {
    const raw = JSON.stringify({
      locationId: 'loc-1',
      cachedTeams: [{ id: 't1', name: 'Team' }],
    })

    expect(parseEnrichmentModalMetadata(raw)).toEqual({ locationId: 'loc-1' })
  })

  it('組織の指定が入っていても取り出さない（組織は web が決める）', () => {
    const raw = JSON.stringify({ locationId: 'loc-1', organizationId: 'org-x', inboxItemId: 'inbox-1' })

    expect(parseEnrichmentModalMetadata(raw)).toEqual({ locationId: 'loc-1' })
  })

  it('locationId が欠けている場合は null を返す', () => {
    const raw = JSON.stringify({ organizationId: 'org-1', inboxItemId: 'inbox-1' })

    expect(parseEnrichmentModalMetadata(raw)).toBeNull()
  })

  it('JSON として不正な文字列は null を返す', () => {
    expect(parseEnrichmentModalMetadata('{{')).toBeNull()
  })
})

describe('parseReassignModalMetadata', () => {
  it('正しい形の JSON をパースする', () => {
    const raw = JSON.stringify({ locationId: 'loc-1' })

    expect(parseReassignModalMetadata(raw)).toEqual({ locationId: 'loc-1' })
  })

  it('Location の ID 以外の値が入っていても、ID だけを取り出す', () => {
    const raw = JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1' })

    expect(parseReassignModalMetadata(raw)).toEqual({ locationId: 'loc-1' })
  })

  it('locationId が欠けている場合は null を返す', () => {
    expect(parseReassignModalMetadata(JSON.stringify({ inboxItemId: 'inbox-1' }))).toBeNull()
  })
})
