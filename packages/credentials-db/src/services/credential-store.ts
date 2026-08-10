import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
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

/**
 * credential を削除する。
 *
 * 呼び出し元でも integration の所有確認を行っているが、readCredential /
 * hasCredential と同様に organizationId を条件に含め、多層防御とする。
 */
export async function deleteCredential(
  integrationId: string,
  organizationId: string,
): Promise<void> {
  await getCredentialsDb()
    .delete(integrationCredentials)
    .where(
      and(
        eq(integrationCredentials.integrationId, integrationId),
        eq(integrationCredentials.organizationId, organizationId),
      ),
    )
}
