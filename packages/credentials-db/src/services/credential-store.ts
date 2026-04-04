import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { getCredentialsDb } from '../db'
import { integrationCredentials } from '../schema/index'
import { getEncryptionProvider } from '../encryption'
import type { CredentialPayload } from '../types'

export async function storeCredential(params: {
  integrationId: string
  organizationId: string
  integrationType: string
  payload: CredentialPayload
}): Promise<void> {
  const encrypted = await getEncryptionProvider().encrypt(JSON.stringify(params.payload))

  await getCredentialsDb()
    .insert(integrationCredentials)
    .values({
      id: createId(),
      integrationId: params.integrationId,
      organizationId: params.organizationId,
      integrationType: params.integrationType,
      encryptedPayload: encrypted,
    })
    .onConflictDoUpdate({
      target: integrationCredentials.integrationId,
      set: { encryptedPayload: encrypted, updatedAt: new Date() },
    })
}

export async function deleteCredential(integrationId: string): Promise<void> {
  await getCredentialsDb()
    .delete(integrationCredentials)
    .where(eq(integrationCredentials.integrationId, integrationId))
}
