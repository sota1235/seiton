/**
 * 組織作成時に note_templates へ初期データとして投入されるデフォルトテンプレート。
 * 投入後は通常のテンプレートとして扱われ、権限のあるメンバーが自由に編集・削除できる。
 * 既存組織へは 0014 マイグレーションで backfill 済み（本文はマイグレーション側にコピーがある）。
 */
export const DEFAULT_NOTE_TEMPLATE = {
  name: '標準テンプレート',
  body: `## 概要
（このノートが束ねるキーの用途・背景を記載する）

## 影響範囲
（漏洩・停止時に影響を受けるシステム・データ）

## Revoke / ローテーション手順
1.

## 関連リンク
- Runbook:
- ダッシュボード:
`,
} as const

export type NoteTemplate = {
  id: string
  name: string
  body: string
}
