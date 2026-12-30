import { z } from 'zod'
import {
  API_TOKEN_MAX_EXPIRES_IN_DAYS,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
  CREDENTIAL_NAME_MAX_LENGTH,
  LOCATION_NAME_MAX_LENGTH,
  ISSUE_LABEL_COLUMN_LENGTH,
  PERMISSION_DETAILS_MAX_DEPTH,
  PERMISSION_DETAILS_MAX_LENGTH,
  isPermissionDetailsWithinLimits,
  uniqueIssueLabels,
} from '@seiton/shared'

/** CUID2 ID スキーマ（全リソースの ID 共通） */
export const idSchema = z.string().min(1).max(36)

/** Issue に付けるラベル。空の配列は、設定を消す。作る先ごとの長さや文字の制限は、サービス層で確かめる */
export const issueLabelsSchema = z
  .array(z.string().max(ISSUE_LABEL_COLUMN_LENGTH))
  .max(100)
  .transform(uniqueIssueLabels)

/** 再利用可能な userId スキーマ */
export const userIdSchema = idSchema

/** Slack User ID スキーマ */
/** Slack のチャンネル ID（公開は C、非公開は G で始まる） */
export const slackChannelIdSchema = z
  .string()
  .regex(/^[CG][A-Z0-9]{7,49}$/, 'チャンネル ID は C か G で始まる英大文字と数字で入力してください')
export const slackUserIdSchema = z.string().min(1).max(50)

/** Credential 名スキーマ（一覧で見分けるための任意の表示名） */
export const credentialNameSchema = z.string().trim().max(CREDENTIAL_NAME_MAX_LENGTH)

/** 用途スキーマ */
export const purposeSchema = z.string().max(500)

/** 権限スキーマ（jsonb） */
export const permissionsSchema = z.object({
  source: z.enum(['scanner', 'manual']),
  summary: z.string().max(200).optional(),
  freeText: z.string().max(5000).optional(),
  // 任意のキーと入れ子を受け付けるため、深さと大きさで上限を決める
  details: z
    .record(z.string(), z.unknown())
    .refine(isPermissionDetailsWithinLimits, {
      message: `details は、入れ子を ${PERMISSION_DETAILS_MAX_DEPTH} 段まで、JSON にした長さを ${PERMISSION_DETAILS_MAX_LENGTH} 文字までにしてください`,
    })
    .optional(),
}).nullable()

/** 機密レベルスキーマ */
export const sensitivityLevelSchema = z.enum(['critical', 'high', 'medium', 'low'])

/** ローテーション期間（日数）スキーマ */
export const rotationPeriodDaysSchema = z.number().int().positive().max(1000)

/** 最終ローテーション日スキーマ（ISO 8601 文字列 → Date に変換） */
export const lastRotatedAtSchema = z.string().datetime().pipe(z.coerce.date())

/** 識別子ヒントスキーマ */
export const identifierHintSchema = z.string().max(50)

/** Location の名前スキーマ */
export const locationNameSchema = z.string().trim().max(LOCATION_NAME_MAX_LENGTH)

/** Location 識別子スキーマ */
export const locationIdentifierSchema = z.string().min(1).max(500)

/** Note スキーマ */
export const noteSchema = z.string().max(1000)

/** チーム名スキーマ */
export const teamNameSchema = z.string().min(1).max(50)

/** チーム説明スキーマ */
export const teamDescriptionSchema = z.string().max(500)

/** サービス ID スキーマ */
export const serviceIdSchema = idSchema

/** キータイプ ID スキーマ */
export const keyTypeIdSchema = idSchema

/** 作成時に指定できる管理者の上限（一括 INSERT が無制限にならないようにする） */
export const MAX_ADMIN_USER_IDS = 50

/**
 * 作成時の管理者指定。
 * 未指定の場合はサービス層で作成者が管理者になる。
 * 空配列は「管理者なしで作成する」の明示指定として扱われる
 */
export const adminUserIdsSchema = z.array(userIdSchema).max(MAX_ADMIN_USER_IDS)

/**
 * Credential 作成時の入力。
 * 直接作成（POST /api/inventory/credentials）と Enrichment（PATCH /api/inventory/:nhiId・
 * POST /api/internal/enrichment）で受け付ける項目を揃えるため、定義はここに集約する
 */
export const credentialInputSchema = z.object({
  serviceId: serviceIdSchema,
  keyTypeId: keyTypeIdSchema,
  name: credentialNameSchema.optional(),
  purpose: purposeSchema.optional(),
  permissions: permissionsSchema.optional(),
  ownerTeamId: idSchema.optional(),
  sensitivityLevel: sensitivityLevelSchema.optional(),
  rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  identifierHint: identifierHintSchema.optional(),
})

/** 手動 Location 作成時の入力。Inventory 一覧からの作成と Credential 詳細からの作成で共通 */
export const manualLocationInputSchema = z.object({
  name: locationNameSchema.optional(),
  identifier: locationIdentifierSchema,
  serviceId: idSchema,
  typeId: idSchema,
  note: noteSchema.optional(),
})

/** Credential 作成 API のリクエストボディ */
export const createCredentialBodySchema = credentialInputSchema.extend({
  adminUserIds: adminUserIdsSchema.optional(),
})

/** 手動 Location 作成 API のリクエストボディ */
export const createManualLocationBodySchema = manualLocationInputSchema.extend({
  adminUserIds: adminUserIdsSchema.optional(),
})

/** ノート関連の文字数上限（DB カラム長と一致させること） */
export const NOTE_LIMITS = {
  TITLE: 200,
  DESCRIPTION: 500,
  BODY: 5000,
} as const

/** ノートタイトルスキーマ */
export const noteTitleSchema = z.string().min(1).max(NOTE_LIMITS.TITLE)

/** ノート説明（一行要約）スキーマ */
export const noteDescriptionSchema = z.string().max(NOTE_LIMITS.DESCRIPTION)

/** ノート本文（メモ書き）スキーマ */
export const noteBodySchema = z.string().max(NOTE_LIMITS.BODY)

/** ノートカテゴリスキーマ */
export const noteCategorySchema = z.enum(['system', 'project', 'team', 'audit', 'other'])

/** ノートステータススキーマ */
export const noteStatusSchema = z.enum(['active', 'archived'])

/** ノートメンバー一括追加の ID 配列スキーマ（1 回あたり上限 200 件） */
export const noteMemberIdsSchema = z.array(idSchema).min(1).max(200)

/** ノートテンプレート名スキーマ */
export const noteTemplateNameSchema = z.string().min(1).max(100)

/** API トークンの発行内容（設定画面での発行と CLI の承認で共通） */
export const apiTokenInputSchema = z.object({
  name: z.string().trim().min(1).max(API_TOKEN_NAME_MAX_LENGTH),
  scope: z.enum(API_TOKEN_SCOPES),
  expiresInDays: z.number().int().min(1).max(API_TOKEN_MAX_EXPIRES_IN_DAYS),
})
