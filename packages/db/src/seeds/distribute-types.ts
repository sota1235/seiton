/**
 * プリセットに存在するが組織サービス側に未コピーのタイプを求める。
 * preset_id 一致（配布済み）に加え、同名の行（カスタムタイプとの衝突）も
 * 配布対象から除外する（0018 step 2 と同じ規則）
 */
export function computeMissingPresetTypes<T extends { id: string; name: string }>(
  presetTypes: T[],
  existing: { presetId: string | null; name: string }[],
): T[] {
  const existingPresetIds = new Set(
    existing.map((e) => e.presetId).filter((v): v is string => v !== null),
  )
  const existingNames = new Set(existing.map((e) => e.name))
  return presetTypes.filter((tp) => !existingPresetIds.has(tp.id) && !existingNames.has(tp.name))
}
