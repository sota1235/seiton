import type { SiteAdapter } from '../adapters/types'

const ICON_SIZES = [16, 32] as const

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 一覧ページの URL を、declarativeContent の originAndPathMatches（RE2）に変換する。
 * クエリと hash は Chrome が除いてから比べる。popup の判定（findAdapter）と同じく末尾のスラッシュを無視する
 */
function listPagePattern(page: string): string {
  return `^${escapeRegExp(page)}/*$`
}

function detailPagePattern(page: string): string {
  return `^${escapeRegExp(page)}/[^/]+/*$`
}

export function targetPagePatterns(adapters: SiteAdapter[]): string[] {
  return adapters.flatMap((adapter) => [
    ...adapter.listPages.map(listPagePattern),
    ...(adapter.detailPages ?? []).map(detailPagePattern),
  ])
}

async function loadIcon(size: number): Promise<ImageData> {
  const res = await fetch(chrome.runtime.getURL(`/icon-target/${size}.png`))
  const bitmap = await createImageBitmap(await res.blob())
  const context = new OffscreenCanvas(size, size).getContext('2d')
  if (!context) throw new Error('アイコンを描画できませんでした')
  context.drawImage(bitmap, 0, 0)
  return context.getImageData(0, 0, size, size)
}

/**
 * 同期対象のページを開いている間だけ、ツールバーのアイコンを切り替えるルールを登録する。
 * 判定は Chrome が行い、拡張はページの URL も内容も読まないため、SaaS への host_permissions は要らない。
 * ルールは Chrome に保存され、ブラウザを再起動しても残る
 */
export async function registerTargetPageIcon(adapters: SiteAdapter[]): Promise<void> {
  // SetIcon は画像のパスを受け取れないため、ImageData にして渡す
  const icons = await Promise.all(ICON_SIZES.map(async (size) => [size, await loadIcon(size)] as const))
  const { onPageChanged, PageStateMatcher, SetIcon } = chrome.declarativeContent

  // 前のバージョンのルールが残っていると、対象から外したページでもアイコンが変わる
  await new Promise<void>((resolve) => onPageChanged.removeRules(undefined, () => resolve()))
  await new Promise<void>((resolve, reject) => {
    onPageChanged.addRules(
      [
        {
          conditions: targetPagePatterns(adapters).map(
            (pattern) => new PageStateMatcher({ pageUrl: { originAndPathMatches: pattern } }),
          ),
          actions: [new SetIcon({ imageData: Object.fromEntries(icons) })],
        },
      ],
      () => {
        const error = chrome.runtime.lastError
        if (error) reject(new Error(error.message))
        else resolve()
      },
    )
  })
}
