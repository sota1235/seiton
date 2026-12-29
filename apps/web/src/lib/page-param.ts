/** 画面の URL のページ番号を読む。不正な値は 1 ページ目として扱う */
export function parsePageParam(value: string | null): number {
  const page = Number(value)
  return Number.isSafeInteger(page) && page > 1 ? page : 1
}
