const TEXT_NODE = 3
const ELEMENT_NODE = 1

/** 要素配下のテキストノードを文書順で返す（空白のみは除外、svg 内は無視） */
export function textNodes(root: Element): string[] {
  const out: string[] = []
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === TEXT_NODE) {
        const text = (child.textContent ?? '').trim()
        if (text) out.push(text)
      } else if (child.nodeType === ELEMENT_NODE && (child as Element).tagName.toLowerCase() !== 'svg') {
        walk(child)
      }
    }
  }
  walk(root)
  return out
}

const graphemes = new Intl.Segmenter()

function isBlank(node: Node): boolean {
  if (node.nodeType === TEXT_NODE) return !(node.textContent ?? '').trim()
  return node.nodeType !== ELEMENT_NODE || (node as Element).tagName.toLowerCase() === 'svg'
}

function textsOf(node: Node): string[] {
  if (node.nodeType === ELEMENT_NODE) return textNodes(node as Element)
  const text = (node.textContent ?? '').trim()
  return text ? [text] : []
}

/**
 * 「アイコン + 文字」の並びから、アイコンを除いたテキスト。
 * 名前が 1 文字のことも、アイコンが複数の符号位置からなる絵文字（⚙️ など）のこともあるため、
 * 文字数ではなく位置で見分ける。最初に枝分かれする要素の先頭の子が、文字なし（画像）か 1 文字ならアイコンとみなす
 */
export function textsWithoutIcon(cell: Element): string[] {
  let children = [cell] as Node[]
  while (children.length === 1 && children[0]!.nodeType === ELEMENT_NODE) {
    children = Array.from(children[0]!.childNodes).filter((node) => !isBlank(node))
  }
  const [first, ...rest] = children
  if (!first) return []
  const firstTexts = textsOf(first)
  const isIcon =
    rest.length > 0 &&
    (firstTexts.length === 0 || (firstTexts.length === 1 && Array.from(graphemes.segment(firstTexts[0]!)).length === 1))
  return (isIcon ? rest : children).flatMap(textsOf)
}

/** 同じ ID が続いたとき、2 件目以降に `#2` のような番号を付ける。台帳から漏らさないため */
export function createIdNumbering(): (baseId: string) => string {
  const countById = new Map<string, number>()
  return (baseId) => {
    const count = (countById.get(baseId) ?? 0) + 1
    countById.set(baseId, count)
    return count === 1 ? baseId : `${baseId}#${count}`
  }
}

/** 開発者向けのページは 2 つのホストで開ける。どちらで開いても同じ URL にし、同期のたびの差分を防ぐ */
export function canonicalDeveloperUrl(url: string): string {
  return url.replace(/^https:\/\/www\.notion\.so\/developers\//, 'https://app.notion.com/developers/')
}

export function pageUrlWithoutHash(doc: Document): string | null {
  const href = doc.location?.href
  if (!href || !href.startsWith('http')) return null
  return href.split('#')[0] ?? href
}
