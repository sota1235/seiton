import { describe, it, expect, vi } from 'vitest'

// @seiton/db は import 時に DATABASE_URL を検証するため、エラークラスのみをモックする
function mockErrorClass(name: string) {
  return class extends Error {
    constructor(
      message: string,
      public readonly code: string,
    ) {
      super(message)
      this.name = name
    }
  }
}

vi.mock('@seiton/db', () => ({
  TeamServiceError: mockErrorClass('TeamServiceError'),
  UserServiceError: mockErrorClass('UserServiceError'),
  AdminServiceError: mockErrorClass('AdminServiceError'),
  IntegrationServiceError: mockErrorClass('IntegrationServiceError'),
  ServiceConfigError: mockErrorClass('ServiceConfigError'),
}))

import {
  TeamServiceError,
  UserServiceError,
  AdminServiceError,
  IntegrationServiceError,
  ServiceConfigError,
} from '@seiton/db'
import { teamErrorResponse } from './team-errors'
import { userErrorResponse } from './user-errors'
import { adminErrorResponse } from './admin-errors'
import { integrationErrorResponse } from './integration-errors'
import { serviceConfigErrorResponse } from './service-config-errors'

async function statusAndBody(res: Response | null) {
  if (!res) return null
  return { status: res.status, body: await res.json() }
}

describe('teamErrorResponse', () => {
  it.each([
    ['NOT_FOUND', 404, 'Not Found'],
    ['DUPLICATE_NAME', 409, 'dup'],
    ['ALREADY_MEMBER', 409, 'dup'],
  ])('%s → %d', async (code, status, error) => {
    const res = await statusAndBody(teamErrorResponse(new TeamServiceError('dup', code as never)))
    expect(res).toEqual({ status, body: { error } })
  })

  it('未知のコードと無関係なエラーは null', () => {
    expect(teamErrorResponse(new TeamServiceError('x', 'UNKNOWN' as never))).toBeNull()
    expect(teamErrorResponse(new Error('x'))).toBeNull()
  })
})

describe('userErrorResponse', () => {
  it.each([
    ['NOT_FOUND', 404, 'Not Found'],
    ['SELF_ROLE_CHANGE', 400, 'msg'],
    ['SELF_REMOVE', 400, 'msg'],
    ['NOT_ADMIN', 403, 'msg'],
    ['LAST_ADMIN', 400, 'msg'],
  ])('%s → %d', async (code, status, error) => {
    const res = await statusAndBody(userErrorResponse(new UserServiceError('msg', code as never)))
    expect(res).toEqual({ status, body: { error } })
  })

  it('無関係なエラーは null', () => {
    expect(userErrorResponse(new Error('x'))).toBeNull()
  })
})

describe('adminErrorResponse', () => {
  it.each([
    ['NOT_FOUND', 404, 'Not Found'],
    ['ALREADY_ADMIN', 409, 'msg'],
  ])('%s → %d', async (code, status, error) => {
    const res = await statusAndBody(adminErrorResponse(new AdminServiceError('msg', code as never)))
    expect(res).toEqual({ status, body: { error } })
  })

  it('無関係なエラーは null', () => {
    expect(adminErrorResponse(new Error('x'))).toBeNull()
  })
})

describe('serviceConfigErrorResponse', () => {
  it.each([
    ['NOT_FOUND', 404],
    ['DUPLICATE', 409],
    ['IN_USE', 409],
    ['PRESET_IMMUTABLE', 400],
    ['INACTIVE_SERVICE', 400],
    ['TENANT_MISMATCH', 400],
  ])('%s → %d', async (code, status) => {
    const res = await statusAndBody(serviceConfigErrorResponse(new ServiceConfigError('msg', code as never)))
    expect(res).toEqual({ status, body: { error: 'msg' } })
  })

  it('未知のコードと無関係なエラーは null', () => {
    expect(serviceConfigErrorResponse(new ServiceConfigError('x', 'UNKNOWN' as never))).toBeNull()
    expect(serviceConfigErrorResponse(new Error('x'))).toBeNull()
  })
})

describe('integrationErrorResponse', () => {
  it('NOT_FOUND → 404', async () => {
    const res = await statusAndBody(integrationErrorResponse(new IntegrationServiceError('x', 'NOT_FOUND' as never)))
    expect(res).toEqual({ status: 404, body: { error: 'Not found' } })
  })

  it('無関係なエラーは null', () => {
    expect(integrationErrorResponse(new Error('x'))).toBeNull()
  })
})
