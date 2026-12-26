import { describe, expect, it } from 'vitest'
import { parseInventoryView, toInventoryQuery } from './inventory-view'

const parse = (query: string) => parseInventoryView(new URLSearchParams(query))

describe('parseInventoryView', () => {
  it('クエリがなければ Location タブの初期状態になる', () => {
    expect(parse('')).toEqual({
      tab: 'locations',
      locationFilters: { search: '', serviceId: '', linkStatus: '', status: '' },
      credentialFilters: { search: '', serviceId: '', status: '' },
    })
  })

  it('開いているタブにだけ絞り込みを適用する', () => {
    const view = parse('tab=credentials&search=deploy&serviceId=svc1&status=archived')
    expect(view.credentialFilters).toEqual({ search: 'deploy', serviceId: 'svc1', status: 'archived' })
    expect(view.locationFilters).toEqual({ search: '', serviceId: '', linkStatus: '', status: '' })
  })

  it('一覧 API が受け付けない値は未指定として扱う', () => {
    const view = parse(`tab=x&status=active&linkStatus=foo&serviceId=${'a'.repeat(37)}&search=${'b'.repeat(201)}`)
    expect(view.tab).toBe('locations')
    expect(view.locationFilters).toEqual({
      search: 'b'.repeat(200),
      serviceId: '',
      linkStatus: '',
      status: '',
    })
  })
})

describe('toInventoryQuery', () => {
  it('未指定の絞り込みは含めない', () => {
    expect(toInventoryQuery(parse('tab=credentials&status=archived'))).toBe('tab=credentials&status=archived')
    expect(toInventoryQuery(parse(''))).toBe('tab=locations')
  })

  it.each([
    'tab=locations&search=a%26b+c&serviceId=svc1&linkStatus=unlinked&status=all',
    'tab=credentials&search=%E6%9C%AC%E7%95%AA&serviceId=svc1&status=archived',
  ])('クエリにして読み戻すと同じ状態になる: %s', (query) => {
    const view = parse(query)
    expect(parse(toInventoryQuery(view))).toEqual(view)
  })
})
