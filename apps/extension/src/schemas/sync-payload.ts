import { z } from 'zod'
import { EXTENSION_SYNC_LIMITS } from '@seiton/shared'

// サーバー（apps/web/src/app/api/extension/sync/schemas.ts）と同じ制約を
// 送信前にクライアント側でも検証する。上限定数は @seiton/shared で共有

const identifierHintSchema = z
  .string()
  .regex(/^[A-Za-z0-9]{1,8}$/)
  .max(EXTENSION_SYNC_LIMITS.IDENTIFIER_HINT)

export const syncCandidateSchema = z
  .object({
    externalId: z.string().min(1).max(EXTENSION_SYNC_LIMITS.EXTERNAL_ID),
    displayName: z.string().min(1).max(EXTENSION_SYNC_LIMITS.DISPLAY_NAME),
    keyTypeName: z.string().min(1).max(EXTENSION_SYNC_LIMITS.KEY_TYPE_NAME),
    identifierHint: identifierHintSchema.nullable(),
    configUrl: z.string().url().max(EXTENSION_SYNC_LIMITS.CONFIG_URL).nullable(),
  })
  .strict()

export const syncPayloadSchema = z
  .object({
    source: z.string().min(1).max(EXTENSION_SYNC_LIMITS.SOURCE),
    adapterVersion: z.number().int().positive(),
    servicePresetName: z.string().min(1).max(EXTENSION_SYNC_LIMITS.SERVICE_PRESET_NAME),
    candidates: z.array(syncCandidateSchema).max(EXTENSION_SYNC_LIMITS.MAX_CANDIDATES),
  })
  .strict()

export const syncApplyPayloadSchema = syncPayloadSchema
  .extend({
    approvedExternalIds: z
      .array(z.string().min(1).max(EXTENSION_SYNC_LIMITS.EXTERNAL_ID))
      .max(EXTENSION_SYNC_LIMITS.MAX_CANDIDATES),
  })
  .strict()

export type SyncPayload = z.infer<typeof syncPayloadSchema>
export type SyncApplyPayload = z.infer<typeof syncApplyPayloadSchema>
