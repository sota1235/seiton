import { expect, type APIRequestContext } from '@playwright/test'

/**
 * E2E テスト用ヘルパー。
 * テストの前提データ（サービス・Credential 等）は認証済みの API 経由で作成し、
 * テスト対象の操作のみを UI で実行する。
 * 並列実行でもテスト同士が干渉しないよう、名前は uniqueName で一意にする。
 */

export function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

async function postJson<T>(
  request: APIRequestContext,
  url: string,
  data: Record<string, unknown>,
): Promise<T> {
  const res = await request.post(url, { data })
  expect(res.status(), `POST ${url} failed: ${await res.text()}`).toBe(201)
  return (await res.json()) as T
}

export type ServiceFixture = {
  serviceId: string
  serviceName: string
  keyTypeId: string
  keyTypeName: string
  locationTypeId: string
  locationTypeName: string
}

/**
 * カスタムサービス + キータイプ + ロケーションタイプを API で作成する。
 * E2E 組織はサービス定義が空のため、Inventory 系のテストはこれで前提を整える。
 */
export async function createServiceFixture(request: APIRequestContext): Promise<ServiceFixture> {
  const serviceName = uniqueName('Svc')
  const keyTypeName = 'API Key'
  const locationTypeName = 'Repository'

  const { service } = await postJson<{ service: { id: string } }>(
    request,
    '/api/settings/services',
    { name: serviceName },
  )
  const { keyType } = await postJson<{ keyType: { id: string } }>(
    request,
    `/api/settings/services/${service.id}/key-types`,
    { name: keyTypeName },
  )
  const { type: locationType } = await postJson<{ type: { id: string } }>(
    request,
    `/api/settings/services/${service.id}/location-types`,
    { name: locationTypeName },
  )

  return {
    serviceId: service.id,
    serviceName,
    keyTypeId: keyType.id,
    keyTypeName,
    locationTypeId: locationType.id,
    locationTypeName,
  }
}

export async function createCredential(
  request: APIRequestContext,
  fixture: ServiceFixture,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string }> {
  const { credential } = await postJson<{ credential: { id: string } }>(
    request,
    '/api/inventory/credentials',
    {
      serviceId: fixture.serviceId,
      keyTypeId: fixture.keyTypeId,
      purpose: uniqueName('purpose'),
      ...overrides,
    },
  )
  return credential
}

export async function createLocation(
  request: APIRequestContext,
  fixture: ServiceFixture,
  identifier: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string }> {
  const { location } = await postJson<{ location: { id: string } }>(
    request,
    '/api/inventory/locations',
    {
      identifier,
      serviceId: fixture.serviceId,
      typeId: fixture.locationTypeId,
      ...overrides,
    },
  )
  return location
}

export async function createTeam(
  request: APIRequestContext,
  name: string,
): Promise<{ id: string }> {
  const { team } = await postJson<{ team: { id: string } }>(request, '/api/teams', {
    name,
    description: '',
  })
  return team
}

/**
 * ユーザーのロールを API で設定する。
 * ロール変更テストが共有ユーザーを書き換えるため、テスト前にベースラインへ戻すのに使う。
 */
export async function setUserRole(
  request: APIRequestContext,
  userId: string,
  role: 'admin' | 'member',
): Promise<void> {
  const res = await request.patch(`/api/users/${userId}`, { data: { role } })
  expect(res.status(), `PATCH /api/users/${userId} failed: ${await res.text()}`).toBe(200)
}

export async function createNote(
  request: APIRequestContext,
  title: string,
): Promise<{ id: string }> {
  const { note } = await postJson<{ note: { id: string } }>(request, '/api/notes', { title })
  return note
}
