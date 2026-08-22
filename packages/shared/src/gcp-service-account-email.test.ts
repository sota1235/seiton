import { describe, expect, it } from 'vitest'
import {
  GCP_SERVICE_ACCOUNT_EMAIL_MAX_LENGTH,
  normalizeGCPServiceAccountEmail,
} from './gcp-service-account-email'

describe('normalizeGCPServiceAccountEmail', () => {
  it('ユーザー作成 SA の形式を受理する', () => {
    expect(normalizeGCPServiceAccountEmail('tenant-abc123@seiton-agents.iam.gserviceaccount.com')).toBe(
      'tenant-abc123@seiton-agents.iam.gserviceaccount.com',
    )
  })

  it('Google 管理 SA（developer.gserviceaccount.com）を受理する', () => {
    expect(normalizeGCPServiceAccountEmail('123456789-compute@developer.gserviceaccount.com')).toBe(
      '123456789-compute@developer.gserviceaccount.com',
    )
  })

  it('前後の空白を落とし小文字に揃える', () => {
    expect(normalizeGCPServiceAccountEmail('  Tenant-A@Proj.iam.gserviceaccount.com \n')).toBe(
      'tenant-a@proj.iam.gserviceaccount.com',
    )
  })

  it.each([
    ['空文字', ''],
    ['ドメインが gserviceaccount.com でない', 'a@b.iam.gserviceaccount.example.com'],
    ['ユーザーの Google アカウント', 'someone@gmail.com'],
    ['@ がない', 'tenant-abc.iam.gserviceaccount.com'],
    ['スペースを含む', 'a b@p.iam.gserviceaccount.com'],
    ['URL が混入している', 'https://p.iam.gserviceaccount.com'],
  ])('%s は null を返す', (_label, input) => {
    expect(normalizeGCPServiceAccountEmail(input)).toBeNull()
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['数値', 123],
    ['オブジェクト', { email: 'a@p.iam.gserviceaccount.com' }],
  ])('string でない入力（%s）は TypeError にせず null を返す', (_label, input) => {
    expect(normalizeGCPServiceAccountEmail(input)).toBeNull()
  })

  it('長すぎる入力は null を返す', () => {
    const local = 'a'.repeat(GCP_SERVICE_ACCOUNT_EMAIL_MAX_LENGTH)
    expect(normalizeGCPServiceAccountEmail(`${local}@p.iam.gserviceaccount.com`)).toBeNull()
  })
})
