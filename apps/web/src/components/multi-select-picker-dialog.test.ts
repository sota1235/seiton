import { describe, expect, it } from 'vitest'
import { serviceTypeOptions } from './multi-select-picker-dialog'

const candidate = (id: string, service?: [string, string], type?: [string, string]) => ({
  id,
  label: id,
  sublabel: null,
  disabled: false,
  ...(service && { service: { id: service[0], name: service[1] } }),
  ...(type && { type: { id: type[0], name: type[1] } }),
})

describe('serviceTypeOptions', () => {
  it('候補に含まれるサービスとタイプを、重複なく名前順で返す', () => {
    expect(
      serviceTypeOptions([
        candidate('1', ['s2', 'Stripe'], ['t3', 'Secret Key']),
        candidate('2', ['s1', 'AWS'], ['t1', 'IAM Access Key']),
        candidate('3', ['s2', 'Stripe'], ['t2', 'Publishable Key']),
        candidate('4', ['s2', 'Stripe'], ['t3', 'Secret Key']),
      ]),
    ).toEqual([
      { id: 's1', name: 'AWS', types: [{ id: 't1', name: 'IAM Access Key' }] },
      {
        id: 's2',
        name: 'Stripe',
        types: [
          { id: 't2', name: 'Publishable Key' },
          { id: 't3', name: 'Secret Key' },
        ],
      },
    ])
  })

  it('サービスを持たない候補は無視する', () => {
    expect(serviceTypeOptions([candidate('1')])).toEqual([])
  })
})
