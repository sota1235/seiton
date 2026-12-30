import { normalizeBaseUrl } from './origin'

const DEFAULT_BASE_URL = 'http://localhost:3000'
const STORAGE_KEY = 'seitonBaseUrl'

/**
 * options ページで設定した seiton の接続先 Origin を返す。
 * 旧バージョンが正規化せずに保存した値（scheme なし・パス付き等）で popup / options が
 * 壊れないよう、読み出し時にも正規化し、不正なら既定値に戻す
 */
export async function getBaseUrl(): Promise<string> {
  const stored = await chrome.storage.local.get(STORAGE_KEY)
  const value = stored[STORAGE_KEY]
  if (typeof value !== 'string' || value.length === 0) return DEFAULT_BASE_URL
  try {
    return normalizeBaseUrl(value)
  } catch {
    return DEFAULT_BASE_URL
  }
}

/** 接続先を Origin に正規化して保存する。不正な URL は InvalidBaseUrlError */
export async function setBaseUrl(baseUrl: string): Promise<string> {
  const normalized = normalizeBaseUrl(baseUrl)
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized })
  return normalized
}
