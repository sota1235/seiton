import type { ProjectsClient } from '@google-cloud/resource-manager'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmDisabledProjects, getSecretManagerDisabledConsumer } from './gcp-api-disabled'

const error = (reason: string, service = 'secretmanager.googleapis.com') =>
  Object.assign(new Error('7 PERMISSION_DENIED'), {
    code: 7,
    reason,
    errorInfoMetadata: { service, consumer: 'projects/123' },
  })

describe('getSecretManagerDisabledConsumer', () => {
  it('Secret Manager API が無効なエラーから、対象のプロジェクトを返す', () => {
    expect(getSecretManagerDisabledConsumer(error('SERVICE_DISABLED'))).toBe('projects/123')
  })

  it.each([
    ['権限不足', error('IAM_PERMISSION_DENIED')],
    ['課金が無効', error('BILLING_DISABLED')],
    ['別の API が無効', error('SERVICE_DISABLED', 'iam.googleapis.com')],
    ['詳細のないエラー', new Error('Secret Manager API has not been used in project 123 before or it is disabled')],
    ['Error でない値', null],
  ])('%s は null を返す', (_, err) => {
    expect(getSecretManagerDisabledConsumer(err)).toBeNull()
  })
})

describe('confirmDisabledProjects', () => {
  const getProject = vi.fn()
  const client = { getProject } as unknown as ProjectsClient

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('エラーが指すプロジェクトと番号が一致するものだけを返す', async () => {
    getProject.mockImplementation(async ({ name }: { name: string }) => [
      { name: name === 'projects/match' ? 'projects/123' : 'projects/456' },
    ])

    const result = await confirmDisabledProjects(client, [
      { projectId: 'match', disabledConsumer: 'projects/123' },
      { projectId: 'other', disabledConsumer: 'projects/123' },
      { projectId: 'denied', disabledConsumer: null },
    ])

    expect(result).toEqual(new Set(['match']))
    expect(getProject).toHaveBeenCalledTimes(2)
  })

  it('エラーが ID で指す場合は、問い合わせずに確認できる', async () => {
    const result = await confirmDisabledProjects(client, [{ projectId: 'p', disabledConsumer: 'projects/p' }])

    expect(result).toEqual(new Set(['p']))
    expect(getProject).not.toHaveBeenCalled()
  })

  it('番号を取得できない場合は、確認できないとみなす', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getProject.mockRejectedValue(new Error('denied'))

    await expect(
      confirmDisabledProjects(client, [{ projectId: 'p', disabledConsumer: 'projects/123' }]),
    ).resolves.toEqual(new Set())
  })
})
