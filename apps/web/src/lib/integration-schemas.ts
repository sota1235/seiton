import { z } from 'zod'

/** integrations.display_name のカラム長と一致させること */
export const INTEGRATION_DISPLAY_NAME_MAX = 200

/** インテグレーション表示名スキーマ（前後の空白は落とす） */
export const integrationDisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(INTEGRATION_DISPLAY_NAME_MAX)

const gcpCredentialSchema = z.object({
  type: z.literal('gcp'),
  serviceAccountKeyJson: z.string().min(1),
  organizationId: z.string().nullable(),
  projectId: z.string().nullable(),
})

const githubCredentialSchema = z.object({
  type: z.literal('github'),
  appId: z.string().min(1),
  privateKey: z.string().min(1),
  installationId: z.number().int().positive(),
  method: z.enum(['private_key', 'kms']),
})

/**
 * credential 入力スキーマ（作成・上書きで共通）。
 * 受け取り専用であり、これらの値をレスポンスに含めてはならない。
 */
export const credentialSchema = z.discriminatedUnion('type', [
  gcpCredentialSchema,
  githubCredentialSchema,
])
