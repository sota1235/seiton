/** AWS リージョンコードの形式（例: ap-northeast-1, us-gov-west-1） */
export const AWS_REGION_REGEX = /^[a-z]{2}(-[a-z]+)+-\d$/

/** スキャンするリージョンを固定せず、AWS アカウントで有効なリージョンをスキャンのたびに調べることを表す値 */
export const AWS_ALL_REGIONS = 'all'

/** integrations.config の `regions` に保存する値 */
export type AWSRegionSetting = typeof AWS_ALL_REGIONS | string[]

/** 1 つの接続で指定できるリージョンの数。AWS の全リージョン（30 あまり）を指定できる大きさにする */
export const AWS_REGION_MAX = 50

/** リージョンの入力（1 行に 1 つ）を、空行と重複を除いた配列にする。形式は API で検証する */
export function splitAWSRegions(text: string): string[] {
  return normalizeRegions(text.split('\n'))
}

/**
 * integrations.config からスキャンするリージョンを取り出す。
 * 複数リージョンに対応する前の接続は `region`（文字列）だけを持つため、それも読む
 */
export function awsRegionsFromConfig(config: Record<string, unknown>): AWSRegionSetting {
  if (config['regions'] === AWS_ALL_REGIONS) return AWS_ALL_REGIONS
  const regions = Array.isArray(config['regions']) ? config['regions'] : [config['region']]
  return normalizeRegions(regions.filter((region): region is string => typeof region === 'string'))
}

function normalizeRegions(regions: string[]): string[] {
  return [...new Set(regions.map((region) => region.trim()).filter((region) => region !== ''))]
}
