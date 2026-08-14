const DEFAULT_BASE_URL = 'http://localhost:3000'
const STORAGE_KEY = 'seitonBaseUrl'

/** options ページで設定した seiton の接続先 Origin を返す */
export async function getBaseUrl(): Promise<string> {
  const stored = await chrome.storage.local.get(STORAGE_KEY)
  const value = stored[STORAGE_KEY]
  return typeof value === 'string' && value.length > 0 ? value : DEFAULT_BASE_URL
}

export async function setBaseUrl(baseUrl: string): Promise<void> {
  // 末尾スラッシュを正規化して保存
  const normalized = baseUrl.replace(/\/+$/, '')
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized })
}
