import { describe, expect, it } from 'vitest'
import { hasPermissions } from './permissions-display'

describe('hasPermissions', () => {
  it.each([null, undefined, '', {}, { source: 'manual' }, { source: 'manual', freeText: '' }, { source: 'scanner', details: {} }])(
    '%j は記録なしとして扱う',
    (value) => expect(hasPermissions(value)).toBe(false),
  )

  it.each([
    'repo',
    { source: 'manual', freeText: 'repo' },
    { source: 'scanner', summary: 'read-write' },
    { source: 'scanner', details: { apis: ['maps'] } },
    { source: 'other', value: 1 },
    { scopes: ['repo'] },
  ])('%j は記録ありとして扱う', (value) => expect(hasPermissions(value)).toBe(true))
})
