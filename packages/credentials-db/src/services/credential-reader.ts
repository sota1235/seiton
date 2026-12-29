import { and, eq } from 'drizzle-orm'
import { getCredentialsDb } from '../db'
import { integrationCredentials } from '../schema/index'
import { getEncryptionProvider } from '../encryption'
import type {
  AnthropicCredentialPayload,
  CloudflareCredentialPayload,
  CredentialPayload,
  DevinCredentialPayload,
  GCPCredentialPayload,
  GitHubCredentialPayload,
  GitHubIssuesCredentialPayload,
  OnePasswordCredentialPayload,
  OpenAICredentialPayload,
} from '../types'

export async function readCredential(
  integrationId: string,
  organizationId: string,
): Promise<CredentialPayload | null> {
  const row = await getCredentialsDb().query.integrationCredentials.findFirst({
    where: and(
      eq(integrationCredentials.integrationId, integrationId),
      eq(integrationCredentials.organizationId, organizationId),
    ),
  })
  if (!row) return null
  const decrypted = await getEncryptionProvider().decrypt(row.encryptedPayload)
  return JSON.parse(decrypted) as CredentialPayload
}

export async function readGCPCredential(
  integrationId: string,
  organizationId: string,
): Promise<GCPCredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'gcp') return null
  return payload
}

export async function readGitHubCredential(
  integrationId: string,
  organizationId: string,
): Promise<GitHubCredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'github') return null
  return payload
}

/**
 * Issue を作るための認証情報を読む。
 *
 * web が復号してよいのはこの種別だけなので、復号する前に種別で絞る。
 * スキャン用の認証情報は、web からはこの関数で読み出せない（docs/specs/spec-issue-tracker.md §4）
 */
export async function readGitHubIssuesCredential(
  integrationId: string,
  organizationId: string,
): Promise<GitHubIssuesCredentialPayload | null> {
  const row = await getCredentialsDb().query.integrationCredentials.findFirst({
    where: and(
      eq(integrationCredentials.integrationId, integrationId),
      eq(integrationCredentials.organizationId, organizationId),
      eq(integrationCredentials.integrationType, 'github_issues'),
    ),
  })
  if (!row) return null
  const payload = JSON.parse(await getEncryptionProvider().decrypt(row.encryptedPayload)) as CredentialPayload
  return payload.type === 'github_issues' ? payload : null
}

export async function readCloudflareCredential(
  integrationId: string,
  organizationId: string,
): Promise<CloudflareCredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'cloudflare') return null
  return payload
}

export async function readOnePasswordCredential(
  integrationId: string,
  organizationId: string,
): Promise<OnePasswordCredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'onepassword') return null
  return payload
}

export async function readAnthropicCredential(
  integrationId: string,
  organizationId: string,
): Promise<AnthropicCredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'anthropic') return null
  return payload
}

export async function readOpenAICredential(
  integrationId: string,
  organizationId: string,
): Promise<OpenAICredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'openai') return null
  return payload
}

export async function readDevinCredential(
  integrationId: string,
  organizationId: string,
): Promise<DevinCredentialPayload | null> {
  const payload = await readCredential(integrationId, organizationId)
  if (!payload || payload.type !== 'devin') return null
  return payload
}

export async function hasCredential(
  integrationId: string,
  organizationId: string,
): Promise<boolean> {
  const row = await getCredentialsDb().query.integrationCredentials.findFirst({
    columns: { id: true },
    where: and(
      eq(integrationCredentials.integrationId, integrationId),
      eq(integrationCredentials.organizationId, organizationId),
    ),
  })
  return row !== undefined
}
