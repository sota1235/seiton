import { describe, expect, it } from 'vitest'
import {
  GCP_SERVICE_ACCOUNT_ACCOUNT_ID_MAX_LENGTH,
  GCP_SERVICE_ACCOUNT_EMAIL_MAX_LENGTH,
  buildServiceAccountEmail,
  buildTenantServiceAccountId,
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

describe('buildTenantServiceAccountId', () => {
  it('組織 ID から tenant- 接頭辞つきの account_id を導出する', () => {
    expect(buildTenantServiceAccountId('p0jyio79i0qly0mx28lepbwv')).toBe(
      'tenant-p0jyio79i0qly0mx28lepbw',
    )
  })

  it('同じ組織 ID からは常に同じ値を返す（プロビジョニングの冪等性の前提）', () => {
    const a = buildTenantServiceAccountId('zacp186ur3dig0ggl3ky14a9')
    const b = buildTenantServiceAccountId('zacp186ur3dig0ggl3ky14a9')
    expect(a).toBe(b)
  })

  it('Google の 30 文字制限に収まる', () => {
    const accountId = buildTenantServiceAccountId('a'.repeat(64))
    expect(accountId).not.toBeNull()
    expect(accountId!.length).toBe(GCP_SERVICE_ACCOUNT_ACCOUNT_ID_MAX_LENGTH)
  })

  it('接頭辞があるため常に英字で始まる（Google の先頭英字制限）', () => {
    expect(buildTenantServiceAccountId('0123456789')).toMatch(/^[a-z]/)
  })

  it('大文字を含む組織 ID は小文字に正規化して受理する', () => {
    expect(buildTenantServiceAccountId('ABCdef')).toBe('tenant-abcdef')
  })

  it.each([
    ['空文字', ''],
    ['ハイフンを含む', 'org-1'],
    ['アンダースコアを含む', 'org_1'],
    ['記号を含む', 'org@1'],
  ])('account_id に使えない組織 ID（%s）は null を返す', (_label, input) => {
    expect(buildTenantServiceAccountId(input)).toBeNull()
  })
})

describe('buildServiceAccountEmail', () => {
  it('account_id とプロジェクト ID から SA メールを組み立てる', () => {
    const email = buildServiceAccountEmail('tenant-abc', 'seiton-agents-staging')
    expect(email).toBe('tenant-abc@seiton-agents-staging.iam.gserviceaccount.com')
  })

  it('組み立てた値は normalizeGCPServiceAccountEmail を通る', () => {
    const email = buildServiceAccountEmail(
      buildTenantServiceAccountId('p0jyio79i0qly0mx28lepbwv')!,
      'seiton-agents-staging',
    )
    expect(normalizeGCPServiceAccountEmail(email)).toBe(email)
    expect(email.length).toBeLessThanOrEqual(GCP_SERVICE_ACCOUNT_EMAIL_MAX_LENGTH)
  })
})
