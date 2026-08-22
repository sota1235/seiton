import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const getClientMock = vi.fn()
  const googleAuthCtorMock = vi.fn()
  return { getClientMock, googleAuthCtorMock }
})

vi.mock('google-auth-library', () => {
  function GoogleAuth(this: Record<string, unknown>, options: Record<string, unknown>) {
    mocks.googleAuthCtorMock(options)
    this.getClient = mocks.getClientMock
  }
  return { GoogleAuth }
})

import { GCP_CLOUD_PLATFORM_SCOPE, resolveGCPSourceAuthClient } from './gcp-source-auth'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('resolveGCPSourceAuthClient', () => {
  it('cloud-platform スコープの ADC からクライアントを解決する', async () => {
    const client = { kind: 'adc-client' }
    mocks.getClientMock.mockResolvedValue(client)

    await expect(resolveGCPSourceAuthClient()).resolves.toBe(client)
    expect(mocks.googleAuthCtorMock).toHaveBeenCalledWith({ scopes: [GCP_CLOUD_PLATFORM_SCOPE] })
  })

  it('ADC が解決できない場合は原因と対処を含むエラーを投げる', async () => {
    mocks.getClientMock.mockRejectedValue(new Error('Could not load the default credentials'))

    await expect(resolveGCPSourceAuthClient()).rejects.toThrow(
      /ADC.*Could not load the default credentials.*gcloud auth application-default login/s,
    )
  })
})
