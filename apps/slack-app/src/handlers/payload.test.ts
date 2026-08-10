import { describe, it, expect } from 'vitest'
import {
  parseEnrichmentActionValue,
  parseEnrichmentModalMetadata,
  parseReassignModalMetadata,
} from './payload'

describe('parseEnrichmentActionValue', () => {
  it('正しい形の JSON をパースする', () => {
    const raw = JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1' })

    expect(parseEnrichmentActionValue(raw)).toEqual({
      inboxItemId: 'inbox-1',
      locationId: 'loc-1',
    })
  })

  it('JSON として不正な文字列は null を返す', () => {
    expect(parseEnrichmentActionValue('not json')).toBeNull()
  })

  it('必須フィールドが欠けている場合は null を返す', () => {
    expect(parseEnrichmentActionValue(JSON.stringify({ inboxItemId: 'inbox-1' }))).toBeNull()
    expect(parseEnrichmentActionValue(JSON.stringify({ locationId: 'loc-1' }))).toBeNull()
  })

  it('空文字のフィールドは null を返す', () => {
    expect(
      parseEnrichmentActionValue(JSON.stringify({ inboxItemId: '', locationId: 'loc-1' })),
    ).toBeNull()
  })

  it('文字列以外の型が入っている場合は null を返す', () => {
    expect(
      parseEnrichmentActionValue(JSON.stringify({ inboxItemId: 123, locationId: 'loc-1' })),
    ).toBeNull()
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
      inboxItemId: 'inbox-1',
      organizationId: 'org-1',
      cachedTeams: [{ id: 't1', name: 'Team' }],
    })

    expect(parseEnrichmentModalMetadata(raw)).toEqual({
      locationId: 'loc-1',
      inboxItemId: 'inbox-1',
      organizationId: 'org-1',
    })
  })

  it('organizationId が欠けている場合は null を返す', () => {
    const raw = JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1' })

    expect(parseEnrichmentModalMetadata(raw)).toBeNull()
  })

  it('JSON として不正な文字列は null を返す', () => {
    expect(parseEnrichmentModalMetadata('{{')).toBeNull()
  })
})

describe('parseReassignModalMetadata', () => {
  it('正しい形の JSON をパースする', () => {
    const raw = JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1' })

    expect(parseReassignModalMetadata(raw)).toEqual({
      inboxItemId: 'inbox-1',
      locationId: 'loc-1',
    })
  })

  it('locationId が欠けている場合は null を返す', () => {
    expect(parseReassignModalMetadata(JSON.stringify({ inboxItemId: 'inbox-1' }))).toBeNull()
  })
})
