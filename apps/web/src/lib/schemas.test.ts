import { describe, expect, it } from 'vitest'
import { PERMISSION_DETAILS_MAX_DEPTH, PERMISSION_DETAILS_MAX_LENGTH } from '@seiton/shared'
import { permissionsSchema } from './schemas'

describe('permissionsSchema', () => {
  const parse = (details: unknown) => permissionsSchema.safeParse({ source: 'scanner', summary: 'api-key', details })

  it('スキャナが記録する形の details は受け取る', () => {
    const details = { apiTargets: [{ service: 'maps.googleapis.com', methods: ['GET'] }], status: 'active' }
    expect(parse(details)).toEqual({ success: true, data: { source: 'scanner', summary: 'api-key', details } })
  })

  it('details は、深さと大きさの上限を超えると受け取らない', () => {
    let deep: unknown = 'leaf'
    for (let i = 0; i <= PERMISSION_DETAILS_MAX_DEPTH; i++) deep = { child: deep }
    const tooDeep = parse(deep)
    const tooLong = parse({ note: 'a'.repeat(PERMISSION_DETAILS_MAX_LENGTH) })

    expect(tooDeep.success).toBe(false)
    expect(tooLong.success).toBe(false)
    // どの項目で断ったかが、API の利用者に伝わること
    expect(tooDeep.error?.issues).toEqual([expect.objectContaining({ path: ['details'] })])
    expect(tooDeep.error?.issues[0]?.message).toContain(`${PERMISSION_DETAILS_MAX_DEPTH} 段まで`)
  })

  it('details のない手入力と null は、これまでどおり受け取る', () => {
    expect(permissionsSchema.safeParse({ source: 'manual', freeText: 'repo' }).success).toBe(true)
    expect(permissionsSchema.safeParse(null).success).toBe(true)
  })
})
