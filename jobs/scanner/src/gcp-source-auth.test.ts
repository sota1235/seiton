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

import {
  GCP_CLOUD_PLATFORM_SCOPE,
  resetGCPSourceAuthClientForTest,
  resolveGCPSourceAuthClient,
} from './gcp-source-auth'

beforeEach(() => {
  vi.clearAllMocks()
  resetGCPSourceAuthClientForTest()
})

describe('resolveGCPSourceAuthClient', () => {
  it('cloud-platform スコープの ADC からクライアントを解決する', async () => {
    const client = { kind: 'adc-client' }
    mocks.getClientMock.mockResolvedValue(client)

    await expect(resolveGCPSourceAuthClient()).resolves.toBe(client)
    expect(mocks.googleAuthCtorMock).toHaveBeenCalledWith({ scopes: [GCP_CLOUD_PLATFORM_SCOPE] })
  })

  it('常駐 worker で ADC 探索を繰り返さないよう、解決済みクライアントをキャッシュする', async () => {
    const client = { kind: 'adc-client' }
    mocks.getClientMock.mockResolvedValue(client)

    await resolveGCPSourceAuthClient()
    await expect(resolveGCPSourceAuthClient()).resolves.toBe(client)
    expect(mocks.googleAuthCtorMock).toHaveBeenCalledTimes(1)
  })

  it('解決に失敗した場合はキャッシュせず、次回の呼び出しで再試行する', async () => {
    mocks.getClientMock.mockRejectedValueOnce(new Error('metadata unavailable'))
    await expect(resolveGCPSourceAuthClient()).rejects.toThrow(/ADC/)

    const client = { kind: 'adc-client' }
    mocks.getClientMock.mockResolvedValue(client)
    await expect(resolveGCPSourceAuthClient()).resolves.toBe(client)
  })

  it('ADC が解決できない場合は原因と対処を含むエラーを投げる', async () => {
    mocks.getClientMock.mockRejectedValue(new Error('Could not load the default credentials'))

    await expect(resolveGCPSourceAuthClient()).rejects.toThrow(
      /ADC.*Could not load the default credentials.*gcloud auth application-default login/s,
    )
  })
})
