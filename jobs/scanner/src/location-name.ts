// DB 接続の副作用を避けるためサブパスから import する（この層は DB に触れない）
import { LOCATION_TYPE_NAMES, type LocationTypeKey } from '@seiton/db/location-type-keys'
import { LOCATION_NAME_MAX_LENGTH } from '@seiton/shared'

/** raw_metadata のうち、スキャナが付けた名前を覚えておくキー */
const GENERATED_NAME_KEY = 'generatedName'

/** varchar の上限は文字単位なので、サロゲートペアの途中で切らない */
function truncate(value: string, max: number): string {
  const chars = [...value]
  return chars.length <= max ? value : `${chars.slice(0, max - 1).join('')}…`
}

/**
 * スキャナが付ける Location の名前。`{タイプ}: {置き場所} / {シークレット名}` の形にする（ADR 044）。
 *
 * 置き場所には、人が読んで分かるものだけを渡す（アカウント ID などは識別子に残る）。
 * 上限を超えるときは、見分ける手がかりになるシークレット名を残して、置き場所を縮める。
 */
export function buildLocationName(
  type: LocationTypeKey,
  places: (string | null)[],
  secretName: string,
): string {
  const prefix = `${LOCATION_TYPE_NAMES[type]}: `
  const secret = secretName.trim()
  const place = places.map((p) => p?.trim()).filter(Boolean).join(' / ')
  if (place === '') return truncate(prefix + secret, LOCATION_NAME_MAX_LENGTH)

  const suffix = ` / ${secret}`
  const room = LOCATION_NAME_MAX_LENGTH - [...prefix].length - [...suffix].length
  if (room < 1) return truncate(prefix + secret, LOCATION_NAME_MAX_LENGTH)
  return prefix + truncate(place, room) + suffix
}

/**
 * 名前に関する書き込みの値。人が付けた名前は上書きしない。
 *
 * 付けた名前を raw_metadata に残し、今の名前がそれと同じ（人が変えていない）か未設定のときだけ
 * 新しい名前にする。これで接続先での改名に追随できる。
 */
export function scannedLocationName(
  existing: { name: string | null; rawMetadata: unknown } | null,
  name: string,
  rawMetadata: Record<string, unknown>,
): { name?: string; rawMetadata: Record<string, unknown> } {
  const previous = (existing?.rawMetadata as Record<string, unknown> | null | undefined)?.[GENERATED_NAME_KEY]
  const namedByHuman = existing !== null && existing.name !== null && existing.name !== previous
  return {
    ...(namedByHuman ? {} : { name }),
    rawMetadata: { ...rawMetadata, [GENERATED_NAME_KEY]: name },
  }
}
