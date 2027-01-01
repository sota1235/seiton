import { sql, type SQL } from 'drizzle-orm'
import { identityLocations } from '@seiton/db'
import { LOCATION_TYPE_NAMES, type LocationTypeKey } from '@seiton/db/location-type-keys'
import { LOCATION_NAME_MAX_LENGTH } from '@seiton/shared'

/** raw_metadata のうち、スキャナが付けた名前を覚えておくキー */
const GENERATED_NAME_KEY = 'generatedName'

/** 画面の入力欄と同じく UTF-16 の長さで数える。サロゲートペアの途中では切らない */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`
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
  const room = LOCATION_NAME_MAX_LENGTH - prefix.length - suffix.length
  if (room < 1) return truncate(prefix + secret, LOCATION_NAME_MAX_LENGTH)
  return prefix + truncate(place, room) + suffix
}

/** 付けた名前を raw_metadata に残す。次のスキャンで、人が名前を変えたかを見分けるために使う */
export function withGeneratedName(rawMetadata: Record<string, unknown>, name: string): Record<string, unknown> {
  return { ...rawMetadata, [GENERATED_NAME_KEY]: name }
}

/**
 * 既存の Location の UPDATE で name に入れる値。未設定か、前回付けた名前のままなら新しい名前にし、
 * 人が付けた名前は残す。
 *
 * スキャン中に人が保存した名前を消さないよう、先に読んだ行ではなく更新時の行で判定する
 * （SET の中の raw_metadata は更新前の値を指す）
 */
export function keepHumanName(name: string): SQL {
  return sql`CASE
    WHEN ${identityLocations.name} IS NULL THEN ${name}
    WHEN ${identityLocations.name} = ${identityLocations.rawMetadata}->>'${sql.raw(GENERATED_NAME_KEY)}' THEN ${name}
    ELSE ${identityLocations.name}
  END`
}
