// Chrome 拡張同期の入力上限。
// DB カラム長（credential_sync_records / identity_credentials）と乖離させないこと。
// IDENTIFIER_HINT は DB の identity_credentials.identifier_hint varchar(50) より
// 意図的に厳しい値（末尾4文字のみ送る設計のため、シークレット全文の混入を弾く）。
export const EXTENSION_SYNC_LIMITS = {
  SOURCE: 50,
  EXTERNAL_ID: 200,
  DISPLAY_NAME: 200,
  KEY_TYPE_NAME: 100,
  IDENTIFIER_HINT: 8,
  CONFIG_URL: 2048,
  METADATA_KEY: 50,
  METADATA_VALUE: 200,
  // Notion は権限をまとめて 1 つの文で表示するため、長めに取る
  CAPABILITY: 500,
  MAX_CAPABILITIES: 20,
  MAX_CANDIDATES: 200,
  SERVICE_PRESET_NAME: 100,
} as const

// 拡張からのリクエストに必須のクライアント識別ヘッダ（CSRF 多層防御の一部）
export const EXTENSION_CLIENT_HEADER = 'x-seiton-client'
export const EXTENSION_CLIENT_HEADER_VALUE = 'extension'

/**
 * 配布している拡張の ID。apps/extension/src/lib/extension-id.ts の公開鍵から決まる。
 * サーバーは、環境変数の指定がなければこの拡張だけを許可する
 */
export const DEFAULT_EXTENSION_ID = 'ooekohaokclpmkoofgilidblkdekfceb'

/** 拡張をダウンロードする web の画面。拡張の更新の案内からも開く */
export const EXTENSION_DOWNLOAD_PAGE_PATH = '/integrations/extension'

/**
 * 権限の表示文言に混ざってはならない、シークレットらしい文字列。
 * 権限名は短い単語の並びなので、英数字と記号が 20 文字以上続くものを拒否する
 */
export const SECRET_LIKE_PATTERN = /[A-Za-z0-9_-]{20,}/

export type SyncDisposition = 'create' | 'update' | 'unchanged' | 'possible_duplicate'

// サーバーに送る同期候補。ペイロード最小化のため、拡張内部でのみ使う表示用
// メタデータ（adapters/types.ts 側）はこの型に含めない
export type SyncCandidate = {
  externalId: string
  displayName: string
  keyTypeName: string
  identifierHint: string | null
  configUrl: string | null
  /** SaaS の画面に表示されている権限。読み取れないページでは省略する */
  capabilities?: string[]
  /** 最終使用日（YYYY-MM-DD）。画面に日付しか出ないため時刻は持たない。不明なら省略する */
  lastUsedOn?: string
}

export type SyncPreviewItem = {
  externalId: string
  disposition: SyncDisposition
  existingCredentialId: string | null
  changedFields: string[]
}

export type SyncDisappearedItem = {
  externalId: string
  credentialId: string
  displayName: string | null
}

export type SyncPreviewResult = {
  items: SyncPreviewItem[]
  disappeared: SyncDisappearedItem[]
}

export type SyncApplyResult = {
  created: number
  updated: number
  unchanged: number
  disappeared: number
}
