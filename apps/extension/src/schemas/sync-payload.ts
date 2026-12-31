import { z } from 'zod'
import { EXTENSION_SYNC_LIMITS, SECRET_LIKE_PATTERN } from '@seiton/shared'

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
    // 画面のリンクになるため、javascript: などを弾いて https だけを通す
    configUrl: z
      .string()
      .url()
      .max(EXTENSION_SYNC_LIMITS.CONFIG_URL)
      .refine((url) => URL.canParse(url) && new URL(url).protocol === 'https:', 'configUrl must be https')
      .nullable(),
    capabilities: z
      .array(
        z
          .string()
          .min(1)
          .max(EXTENSION_SYNC_LIMITS.CAPABILITY)
          .refine((text) => !SECRET_LIKE_PATTERN.test(text), 'capability looks like a secret'),
      )
      .max(EXTENSION_SYNC_LIMITS.MAX_CAPABILITIES)
      .optional(),
    lastUsedOn: z.string().date().optional(),
  })
  .strict()

export const syncPayloadSchema = z
  .object({
    source: z.string().min(1).max(EXTENSION_SYNC_LIMITS.SOURCE),
    adapterVersion: z.number().int().positive(),
    servicePresetName: z.string().min(1).max(EXTENSION_SYNC_LIMITS.SERVICE_PRESET_NAME),
    candidates: z.array(syncCandidateSchema).max(EXTENSION_SYNC_LIMITS.MAX_CANDIDATES),
    /** 読み取れなかった行がある。true なら、一覧にないキーを「消失」と判定しない */
    partial: z.boolean().optional(),
    /** 1 件だけを表示する詳細ページから読み取った。true なら、同期済みのキーの更新だけを受け付ける */
    detailPage: z.boolean().optional(),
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
