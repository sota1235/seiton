import { describe, it, expect, vi } from 'vitest'

// @seiton/db は import 時に DATABASE_URL を検証するため、エラークラスのみをモックする
vi.mock('@seiton/db', () => ({
  CredentialServiceError: class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialServiceError'
    }
  },
  EnrichmentError: class EnrichmentError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'EnrichmentError'
    }
  },
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'ServiceConfigError'
    }
  },
}))

import { CredentialServiceError, EnrichmentError, ServiceConfigError } from '@seiton/db'
import { credentialErrorResponse } from './credential-errors'

async function statusAndBody(res: Response | null) {
  if (!res) return null
  return { status: res.status, body: await res.json() }
}

describe('credentialErrorResponse', () => {
  it('DUPLICATE は 409 でメッセージを返す', async () => {
    const res = credentialErrorResponse(new CredentialServiceError('重複しています', 'DUPLICATE'))

    await expect(statusAndBody(res)).resolves.toEqual({
      status: 409,
      body: { error: '重複しています', code: 'DUPLICATE' },
    })
  })

  it('ALREADY_LINKED は 409 を返す', async () => {
    const res = credentialErrorResponse(new CredentialServiceError('linked', 'ALREADY_LINKED'))

    await expect(statusAndBody(res)).resolves.toEqual({
      status: 409,
      body: { error: 'Already linked', code: 'ALREADY_LINKED' },
    })
  })

  it('INVALID_ADMIN は 400 でメッセージを返す', async () => {
    const res = credentialErrorResponse(
      new CredentialServiceError('管理者に指定したユーザーが見つかりません', 'INVALID_ADMIN'),
    )

    await expect(statusAndBody(res)).resolves.toEqual({
      status: 400,
      body: { error: '管理者に指定したユーザーが見つかりません', code: 'INVALID_ADMIN' },
    })
  })

  it('SCANNER_MANAGED は 400 でメッセージを返す', async () => {
    const res = credentialErrorResponse(new CredentialServiceError('スキャナ管理', 'SCANNER_MANAGED'))

    await expect(statusAndBody(res)).resolves.toEqual({
      status: 400,
      body: { error: 'スキャナ管理', code: 'SCANNER_MANAGED' },
    })
  })

  it('NOT_FOUND は既定で 404 を返し、詳細は伏せる', async () => {
    const res = credentialErrorResponse(new CredentialServiceError('Team not found', 'NOT_FOUND'))

    await expect(statusAndBody(res)).resolves.toEqual({
      status: 404,
      body: { error: 'Not Found' },
    })
  })

  it('作成系（notFoundStatus: 400）の NOT_FOUND は 400 で理由を返す', async () => {
    const res = credentialErrorResponse(new CredentialServiceError('Team not found', 'NOT_FOUND'), {
      notFoundStatus: 400,
    })

    await expect(statusAndBody(res)).resolves.toEqual({
      status: 400,
      body: { error: 'Team not found' },
    })
  })

  it('EnrichmentError の NOT_FOUND は 404 を返す', async () => {
    await expect(
      statusAndBody(credentialErrorResponse(new EnrichmentError('Location not found', 'NOT_FOUND'))),
    ).resolves.toEqual({ status: 404, body: { error: 'Not Found' } })
  })

  it('未知のコードは null を返し、マッピング漏れを 500 として表面化させる', () => {
    const unknown = new CredentialServiceError('未知', 'FUTURE_CODE' as 'NOT_FOUND')

    expect(credentialErrorResponse(unknown)).toBeNull()
  })

  it('ServiceConfigError も変換する', async () => {
    const res = credentialErrorResponse(new ServiceConfigError('service not found', 'TENANT_MISMATCH'))

    expect(res).not.toBeNull()
    expect(res!.status).toBe(400)
  })

  it('対象外のエラーは null を返す（呼び出し側で rethrow する）', () => {
    expect(credentialErrorResponse(new Error('boom'))).toBeNull()
    expect(credentialErrorResponse('not an error')).toBeNull()
  })
})
