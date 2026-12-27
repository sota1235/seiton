import type { MaskedHint } from '../lib/sanitize'

/**
 * サイトアダプタが DOM から抽出する credential 候補。
 * identifierHint は branded type（sanitizeHint() 経由でしか作れない）で、
 * シークレット全文が混入しない契約を型で強制する。
 * metadata は popup での表示専用。サーバーには送信しない
 */
export type CredentialCandidate = {
  /** SaaS 側でキーを一意に識別する ID（例: Notion インテグレーションの UUID） */
  externalId: string
  /** SaaS 側での表示名（例: インテグレーション名） */
  displayName: string
  /** seiton のキータイプ名。組織で有効化済みの credential_key_types.name と一致させる */
  keyTypeName: string
  identifierHint: MaskedHint | null
  /** SaaS 側の設定ページへのディープリンク */
  configUrl: string | null
  /** 画面に表示されている権限 */
  capabilities?: string[]
  /** 最終使用日（YYYY-MM-DD） */
  lastUsedOn?: string
  /** popup 表示専用の補足情報（サーバーに送らない） */
  metadata: Record<string, string>
}

export type ExtractionResult =
  | {
      ok: true
      credentials: CredentialCandidate[]
      /** 一部のカードだけパースに失敗した場合の警告（全体は成功扱い） */
      warnings: string[]
    }
  | {
      ok: false
      error: 'PARSE_FAILED' | 'NOT_LOGGED_IN' | 'UNSUPPORTED_VIEW'
      detail: string
    }

/**
 * SaaS ごとのサイトアダプタ。
 * 追加する場合はディレクトリ（adapters/<id>/）を作り registry.ts に1行足す。
 *
 * 契約:
 * - extract は表示中の DOM のみを読む。reveal ボタンの操作・input の .value の
 *   読み取り等、マスクを解除する操作は行わないこと
 * - ヒントは必ず sanitizeHint() を通すこと（型で強制される）
 * - セレクタは表示文言でなく構造属性（href / data-*）を優先すること（i18n 耐性）
 */
export interface SiteAdapter {
  /** source 識別子。credential_sync_records.source に保存される（最大50文字） */
  id: string
  /** セレクタ変更のたびに bump する。payload に同梱されサーバーに記録される */
  version: number
  /** seiton のサービスプリセット名（services.name と一致させる） */
  servicePresetName: string
  /** このアダプタが対応するページの URL パターン（前方一致で判定） */
  urlPrefixes: string[]
  /**
   * ログイン中の本人の分しか一覧に出ないページか。true なら source を seiton のユーザーごとに分け、
   * 他の人の同名のキーとの混同や、他の人のキーを「消失」と誤判定することを防ぐ
   */
  personal?: boolean
  extract(doc: Document): ExtractionResult
}
