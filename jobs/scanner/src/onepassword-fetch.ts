/**
 * 1Password Service Accounts への fetch 層（spec-integration-1password.md §2 / §6.3）。
 *
 * 公式 SDK（@1password/sdk）の呼び出しをここに隔離し、スキャナ本体からモック
 * 可能にする。使用するのは vaults.list() / items.list() のみで、どちらも
 * メタデータだけを返す。items.get()（シークレット値を含む）は一切呼ばない。
 */

export type OnePasswordVault = {
  vaultId: string
  vaultName: string
}

export type OnePasswordItem = {
  vaultId: string
  itemId: string
  title: string
  category: string | null
  tags: string[]
  websites: string[]
  createdAt: string | null
  updatedAt: string | null
}

/** fetch 層が必要とする SDK クライアントの最小形（テストではこの形でモックする） */
export type OnePasswordClient = {
  vaults: {
    list(): Promise<
      Array<{
        id: string
        title: string
      }>
    >
  }
  items: {
    list(vaultId: string): Promise<
      Array<{
        id: string
        title: string
        category: string
        vaultId: string
        tags: string[]
        websites: Array<{ url: string }>
        createdAt: Date
        updatedAt: Date
      }>
    >
  }
}

/**
 * Service Account トークンで認証した SDK クライアントを作成する。
 * トークン失効・ネットワーク不通はここで throw し、スキャン全体を失敗させる
 */
export async function createOnePasswordClient(
  serviceAccountToken: string,
): Promise<OnePasswordClient> {
  // SDK は WASM コアを含むため、スキャナの起動（CLI ヘルプ等）を重くしないよう遅延 import する
  const { createClient } = await import('@1password/sdk')
  const client = await createClient({
    auth: serviceAccountToken,
    integrationName: 'seiton',
    integrationVersion: '1.0.0',
  })
  return client as unknown as OnePasswordClient
}

/**
 * Service Account がアクセスできる Vault を列挙する。
 *
 * NOTE: エラーを握りつぶさず throw する。Vault 一覧は「どの Vault の未検出を
 * 判定してよいか」の分母になるため、取得失敗を「0 件」として返すと
 * soft-delete で既存 location が誤って全削除される（cloudflare-fetch.ts の
 * fetchWorkersScripts と同じ理由）。
 */
export async function fetchOnePasswordVaults(client: OnePasswordClient): Promise<OnePasswordVault[]> {
  const vaults = await client.vaults.list()
  const results: OnePasswordVault[] = []
  for (const vault of vaults ?? []) {
    if (!vault.id) continue
    results.push({ vaultId: vault.id, vaultName: vault.title ?? vault.id })
  }
  return results
}

/**
 * Vault 内のアイテムのメタデータを列挙する（read 1 回 / Vault）。
 * 返るのは ItemOverview（id・タイトル・カテゴリ・タグ・URL・時刻）のみで、
 * シークレット値は含まれない。
 *
 * NOTE: エラーは throw する。Vault 単位の失敗の許容（soft-delete からの除外・
 * 未検出判定のスキップ）は呼び出し側（scanOnePasswordIntegration）で行う。
 */
export async function fetchOnePasswordVaultItems(
  client: OnePasswordClient,
  vaultId: string,
): Promise<OnePasswordItem[]> {
  const items = await client.items.list(vaultId)
  const results: OnePasswordItem[] = []
  for (const item of items ?? []) {
    if (!item.id) continue
    results.push({
      // アイテムが別 Vault へ移動した場合に追随できるよう、レスポンス側の vaultId を優先する
      vaultId: item.vaultId ?? vaultId,
      itemId: item.id,
      title: item.title ?? item.id,
      category: typeof item.category === 'string' ? item.category : null,
      tags: (item.tags ?? []).filter((tag): tag is string => typeof tag === 'string'),
      websites: (item.websites ?? [])
        .map((site) => site?.url)
        .filter((url): url is string => typeof url === 'string'),
      createdAt: item.createdAt instanceof Date ? item.createdAt.toISOString() : null,
      updatedAt: item.updatedAt instanceof Date ? item.updatedAt.toISOString() : null,
    })
  }
  return results
}
