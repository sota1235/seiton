import { fetchJsonWithTimeout } from './external-api'
import { logScannerError } from './scanner-error'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'

const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4'

/**
 * Cloudflare API のエラー。status を持たせることで classifyScannerError が
 * HTTP ステータスコードとして分類できるようにする（403/404 は権限エラー扱い）。
 */
export class CloudflareApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'CloudflareApiError'
  }
}

type CloudflareEnvelope<T> = {
  success: boolean
  errors?: Array<{ code?: number; message?: string }>
  result: T
  result_info?: {
    page?: number
    per_page?: number
    count?: number
    total_count?: number
  }
}

export type DiscoveredCloudflareAccountToken = {
  tokenId: string
  name: string | null
  status: string | null
  /** 最終使用日時。使用記録がなければ null */
  lastUsedAt: Date | null
  rawMetadata: Record<string, unknown>
}

export type DiscoveredWorkersSecret = {
  scriptName: string
  secretName: string
  locationType: typeof LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET
  rawMetadata: Record<string, unknown>
}

async function cfGet<T>(
  apiToken: string,
  path: string,
  searchParams?: Record<string, string>,
): Promise<CloudflareEnvelope<T>> {
  const url = new URL(`${CLOUDFLARE_API_BASE}${path}`)
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    url.searchParams.set(key, value)
  }

  // JSON でないレスポンス（ゲートウェイエラー等）は body が null になり、下の status 判定に任せる
  const result = await fetchJsonWithTimeout(url, {
    headers: {
      authorization: `Bearer ${apiToken}`,
      'content-type': 'application/json',
    },
  })
  const response = result.response
  const body = result.body as CloudflareEnvelope<T> | null

  if (!response.ok || !body?.success) {
    const apiMessage = body?.errors?.map((e) => e.message).filter(Boolean).join('; ')
    throw new CloudflareApiError(
      `Cloudflare API error (${response.status}) for ${path}${apiMessage ? `: ${apiMessage}` : ''}`,
      response.status,
    )
  }

  return body
}

/** 日時の文字列を Date にする。値がない・解釈できない場合は null */
function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

// トークン数の異常時にも無限ループしないよう、ページングの上限を設ける
const MAX_PAGES = 200

/**
 * Account API Token を列挙する（GET /accounts/{account_id}/tokens、要 Account API Tokens Read）。
 *
 * レスポンスにトークンの値は含まれない（メタデータのみ）。
 * トークンは Credential の作成にのみ使われ soft-delete の判定には関与しないため、
 * 取得失敗はログに記録して空配列を返す（スキャン全体は継続する）。
 */
export async function fetchAccountApiTokens(
  apiToken: string,
  accountId: string,
  /** 取得失敗を呼び出し側へ通知する（トークンの消失判定をスキップする根拠） */
  onFailure?: () => void,
): Promise<DiscoveredCloudflareAccountToken[]> {
  try {
    const results: DiscoveredCloudflareAccountToken[] = []

    for (let page = 1; page <= MAX_PAGES; page++) {
      const { result, result_info } = await cfGet<
        Array<{
          id?: string
          name?: string | null
          status?: string | null
          issued_on?: string | null
          modified_on?: string | null
          not_before?: string | null
          expires_on?: string | null
          last_used_on?: string | null
          policies?: Array<{
            effect?: string
            permission_groups?: Array<{ id?: string; name?: string | null }>
          }>
        }>
      >(apiToken, `/accounts/${encodeURIComponent(accountId)}/tokens`, {
        page: String(page),
        per_page: '50',
      })

      for (const token of result ?? []) {
        if (!token.id) continue
        results.push({
          tokenId: token.id,
          name: token.name ?? null,
          status: token.status ?? null,
          lastUsedAt: parseTimestamp(token.last_used_on),
          rawMetadata: {
            id: token.id,
            name: token.name ?? null,
            status: token.status ?? null,
            issuedOn: token.issued_on ?? null,
            modifiedOn: token.modified_on ?? null,
            notBefore: token.not_before ?? null,
            expiresOn: token.expires_on ?? null,
            lastUsedOn: token.last_used_on ?? null,
            permissionGroups: (token.policies ?? []).flatMap((policy) =>
              (policy.permission_groups ?? []).map((group) => group.name).filter((name): name is string => Boolean(name)),
            ),
          },
        })
      }

      const totalCount = result_info?.total_count
      if (!result || result.length === 0) break
      if (totalCount !== undefined && results.length >= totalCount) break
      if (result_info === undefined) break // ページング情報がなければ全件返ってきている
    }

    return results
  } catch (err) {
    logScannerError(`fetching account API tokens for account ${accountId}`, err)
    onFailure?.()
    return []
  }
}

/**
 * Workers スクリプトを列挙する（GET /accounts/{account_id}/workers/scripts、要 Workers Scripts Read）。
 *
 * NOTE: エラーを握りつぶさず throw する。スクリプト一覧は identity_locations の
 * soft-delete 判定の分母になるため、取得失敗を「0 件」として返すと既存 location が
 * 誤って全削除される（gcp-fetch.ts の fetchOrganizationProjects と同じ理由）。
 */
export async function fetchWorkersScripts(
  apiToken: string,
  accountId: string,
): Promise<Array<{ scriptName: string; rawMetadata: Record<string, unknown> }>> {
  const { result } = await cfGet<
    Array<{ id?: string; created_on?: string | null; modified_on?: string | null }>
  >(apiToken, `/accounts/${encodeURIComponent(accountId)}/workers/scripts`)

  const results: Array<{ scriptName: string; rawMetadata: Record<string, unknown> }> = []
  for (const script of result ?? []) {
    if (!script.id) continue
    results.push({
      scriptName: script.id,
      rawMetadata: {
        id: script.id,
        createdOn: script.created_on ?? null,
        modifiedOn: script.modified_on ?? null,
      },
    })
  }
  return results
}

/**
 * Workers スクリプトに設定されたシークレットを列挙する
 * （GET /accounts/{account_id}/workers/scripts/{script_name}/secrets）。
 * レスポンスはシークレット名と種別のみで、値は含まれない。
 *
 * NOTE: エラーは throw する。スクリプト単位の失敗の許容（soft-delete からの除外）は
 * 呼び出し側（discoverCloudflareResources）で行う。
 */
export async function fetchWorkersScriptSecrets(
  apiToken: string,
  accountId: string,
  scriptName: string,
): Promise<DiscoveredWorkersSecret[]> {
  const { result } = await cfGet<Array<{ name?: string; type?: string | null }>>(
    apiToken,
    `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/secrets`,
  )

  const results: DiscoveredWorkersSecret[] = []
  for (const secret of result ?? []) {
    if (!secret.name) continue
    results.push({
      scriptName,
      secretName: secret.name,
      locationType: LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET,
      rawMetadata: {
        name: secret.name,
        type: secret.type ?? null,
        scriptName,
      },
    })
  }
  return results
}

/**
 * スキャンに使っているトークン自身のトークン ID を取得する。
 *
 * 預かったトークンはセルフインベントリの管理 Credential として登録済みのため、
 * スキャンで列挙したトークンから自分自身を除外するのに使う（同じ物理トークンが
 * インベントリに二重登録されるのを防ぐ）。
 *
 * アカウントトークン・ユーザートークンのどちらを預けられても解決できるよう
 * 両方の verify エンドポイントを試し、どちらでも特定できなければ null を返す
 * （除外をあきらめるだけで、スキャンは継続する）。
 */
export async function fetchSelfTokenId(apiToken: string, accountId: string): Promise<string | null> {
  try {
    const { result } = await cfGet<{ id?: string }>(
      apiToken,
      `/accounts/${encodeURIComponent(accountId)}/tokens/verify`,
    )
    if (result?.id) return result.id
  } catch {
    // アカウントトークンではない場合はユーザートークンとして verify を試す
  }

  try {
    const { result } = await cfGet<{ id?: string }>(apiToken, '/user/tokens/verify')
    return result?.id ?? null
  } catch (err) {
    logScannerError('verifying Cloudflare API token', err)
    return null
  }
}
