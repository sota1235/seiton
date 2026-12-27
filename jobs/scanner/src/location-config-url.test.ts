import { describe, it, expect } from 'vitest'
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'
import { buildLocationConfigUrl } from './location-config-url'

describe('buildLocationConfigUrl', () => {
  it('org secret は組織の Actions シークレット設定ページを返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, 'my-org')).toBe(
      'https://github.com/organizations/my-org/settings/secrets/actions',
    )
  })

  it('repo secret はリポジトリの Actions シークレット設定ページを返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, 'my-org/my-repo')).toBe(
      'https://github.com/my-org/my-repo/settings/secrets/actions',
    )
  })

  it('env secret はリポジトリの環境一覧ページを返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, 'my-org/my-repo/production')).toBe(
      'https://github.com/my-org/my-repo/settings/environments',
    )
  })

  it('env secret の環境名に / が含まれてもリポジトリまでで解釈する', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, 'my-org/my-repo/release/v1')).toBe(
      'https://github.com/my-org/my-repo/settings/environments',
    )
  })

  it('gcp secret manager はシークレットのバージョン一覧ページを返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, 'my-project/db-password')).toBe(
      'https://console.cloud.google.com/security/secret-manager/secret/db-password/versions?project=my-project',
    )
  })

  it('cloudflare workers secret は Worker の設定ページを返す', () => {
    expect(
      buildLocationConfigUrl(
        LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET,
        '0123456789abcdef0123456789abcdef/my-worker/API_KEY',
      ),
    ).toBe(
      'https://dash.cloudflare.com/0123456789abcdef0123456789abcdef/workers/services/view/my-worker/production/settings',
    )
  })

  it('aws secrets manager はシークレットの詳細ページを返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, 'ap-northeast-1/db-password')).toBe(
      'https://ap-northeast-1.console.aws.amazon.com/secretsmanager/secret?name=db-password&region=ap-northeast-1',
    )
  })

  it('aws secrets manager のシークレット名に / が含まれても 1 つの名前として解釈する', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, 'us-east-1/prod/db-password')).toBe(
      'https://us-east-1.console.aws.amazon.com/secretsmanager/secret?name=prod%2Fdb-password&region=us-east-1',
    )
  })

  it('path の各セグメントを URL エンコードする', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, 'my org/my repo')).toBe(
      'https://github.com/my%20org/my%20repo/settings/secrets/actions',
    )
    // セグメント区切りの / までエンコードしてパスを壊さないこと
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, 'proj/a+b')).toBe(
      'https://console.cloud.google.com/security/secret-manager/secret/a%2Bb/versions?project=proj',
    )
  })

  it('devin_secret は Secrets の管理ページを返す（名前に / を含んでもよい）', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.DEVIN_SECRET, 'org-abc/API_KEY')).toBe('https://app.devin.ai/settings/secrets')
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.DEVIN_SECRET, 'org-abc/a/b')).toBe('https://app.devin.ai/settings/secrets')
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.DEVIN_SECRET, 'org-abc')).toBeNull()
  })

  it('path のセグメント数が想定と異なる場合は null を返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, 'my-org/my-repo')).toBeNull()
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, 'my-org')).toBeNull()
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, 'my-org/my-repo')).toBeNull()
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, 'my-project')).toBeNull()
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET, 'account/script')).toBeNull()
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, 'ap-northeast-1')).toBeNull()
  })

  it('空のセグメントを含む path は null を返す', () => {
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, 'my-org/')).toBeNull()
    expect(buildLocationConfigUrl(LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, '')).toBeNull()
  })

  it('未対応のロケーションタイプは null を返す', () => {
    expect(buildLocationConfigUrl('unknown_type', 'foo/bar')).toBeNull()
  })
})
