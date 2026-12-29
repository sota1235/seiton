/** 1 回のドレインの経過時間上限の既定値（秒） */
export const DEFAULT_DRAIN_MAX_SECONDS = 300

/**
 * SCANNER_DRAIN_MAX_SECONDS（1 回のドレインの経過時間上限・秒）を解釈する。
 *
 * 不正な値をそのまま数値化して使うと、気づきにくい形でスキャンが壊れる:
 *   - 数値でない文字列 → NaN → 期限の比較が常に偽になり、上限が効かなくなる
 *   - 0 や負の値       → 最初の判定で打ち切られ、何も処理しないまま毎回終了する
 * 未設定・空文字は既定値を使い、それ以外の不正な値は警告したうえで既定値に戻す。
 */
export function resolveDrainMaxSeconds(
  raw: string | undefined,
  warn: (message: string) => void = console.warn,
): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_DRAIN_MAX_SECONDS
  }

  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) {
    warn(
      `[worker] SCANNER_DRAIN_MAX_SECONDS=${JSON.stringify(raw)} is not a positive number; ` +
        `falling back to ${DEFAULT_DRAIN_MAX_SECONDS}s`,
    )
    return DEFAULT_DRAIN_MAX_SECONDS
  }

  return value
}
