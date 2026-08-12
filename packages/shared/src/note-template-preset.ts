/**
 * ノート作成時に選択できるプリセットテンプレート。
 * システム提供のため編集・削除不可（組織独自のテンプレートは note_templates テーブルで管理する）。
 */
export const NOTE_TEMPLATE_PRESET = {
  id: 'preset-default',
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
  isPreset: boolean
}
