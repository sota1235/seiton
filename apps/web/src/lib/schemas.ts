import { z } from 'zod'

/** CUID2 ID スキーマ（全リソースの ID 共通） */
export const idSchema = z.string().min(1).max(36)

/** 再利用可能な userId スキーマ */
export const userIdSchema = idSchema

/** Slack User ID スキーマ */
export const slackUserIdSchema = z.string().min(1).max(50)

/** 用途スキーマ */
export const purposeSchema = z.string().max(500)

/** 権限スキーマ（jsonb） */
export const permissionsSchema = z.object({
  source: z.enum(['scanner', 'manual']),
  summary: z.string().max(200).optional(),
  freeText: z.string().max(5000).optional(),
  details: z.record(z.unknown()).optional(),
}).nullable()

/** 機密レベルスキーマ */
export const sensitivityLevelSchema = z.enum(['critical', 'high', 'medium', 'low'])

/** ローテーション期間（日数）スキーマ */
export const rotationPeriodDaysSchema = z.number().int().positive().max(1000)

/** 最終ローテーション日スキーマ（ISO 8601 文字列 → Date に変換） */
export const lastRotatedAtSchema = z.string().datetime().pipe(z.coerce.date())

/** 識別子ヒントスキーマ */
export const identifierHintSchema = z.string().max(50)

/** Location 識別子スキーマ */
export const locationIdentifierSchema = z.string().min(1).max(500)

/** インテグレーションタイプスキーマ */
export const integrationTypeSchema = z.enum(['github', 'aws', 'gcp', 'other'])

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

/** ノート関連の文字数上限（DB カラム長と一致させること） */
export const NOTE_LIMITS = {
  TITLE: 200,
  DESCRIPTION: 500,
  BODY: 5000,
  REFERENCE_URL: 2048,
} as const

/** ノートタイトルスキーマ */
export const noteTitleSchema = z.string().min(1).max(NOTE_LIMITS.TITLE)

/** ノート説明（一行要約）スキーマ */
export const noteDescriptionSchema = z.string().max(NOTE_LIMITS.DESCRIPTION)

/** ノート本文（メモ書き）スキーマ */
export const noteBodySchema = z.string().max(NOTE_LIMITS.BODY)

/** ノート参考リンクスキーマ */
export const noteReferenceUrlSchema = z.string().url().max(NOTE_LIMITS.REFERENCE_URL)

/** ノートカテゴリスキーマ */
export const noteCategorySchema = z.enum(['system', 'project', 'team', 'audit', 'other'])

/** ノートステータススキーマ */
export const noteStatusSchema = z.enum(['active', 'archived'])

/** ノートメンバー一括追加の ID 配列スキーマ（1 回あたり上限 200 件） */
export const noteMemberIdsSchema = z.array(idSchema).min(1).max(200)

/** ノートテンプレート名スキーマ */
export const noteTemplateNameSchema = z.string().min(1).max(100)
