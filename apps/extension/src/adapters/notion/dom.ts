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

/** アバターの頭文字や絵文字アイコン（1 グラフェム）を除いたテキスト */
export function labelTexts(cell: Element): string[] {
  return textNodes(cell).filter((t) => Array.from(t).length > 1)
}

export function pageUrlWithoutHash(doc: Document): string | null {
  const href = doc.location?.href
  if (!href || !href.startsWith('http')) return null
  return href.split('#')[0] ?? href
}
