import type { PromptAction } from './messages'

/**
 * SaaS のページ右上に出す案内カード。
 *
 * ページ側のスクリプトからも要素を消したり重ねたりできる場所なので、次を守る:
 * - 同期の操作を置かない（承認は popup だけで行う）
 * - 組織名・件数など、seiton から得た情報を出さない
 * - ページが作り出したクリック（isTrusted が false）には反応しない
 */

const CSS = `
:host { all: initial; position: fixed; top: 16px; right: 16px; z-index: 2147483647; }
section {
  box-sizing: border-box; width: 320px; max-width: calc(100vw - 32px); padding: 14px 16px;
  border: 1px solid #d1d5db; border-radius: 8px; background: #fff; color: #111827;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.16); font: 13px/1.6 system-ui, sans-serif;
}
strong { display: block; font-size: 14px; }
p { margin: 4px 0 12px; }
div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
button { padding: 5px 12px; border: 1px solid #d1d5db; border-radius: 4px; background: #fff; color: #111827; font: inherit; cursor: pointer; }
button:hover { background: #f3f4f6; }
button:focus-visible { outline: 2px solid #16a34a; outline-offset: 2px; }
button.primary { border-color: #111827; background: #111827; color: #fff; }
button.primary:hover { background: #374151; }
button.link { padding: 0; border: 0; background: none; color: #6b7280; text-decoration: underline; }
`

export type PromptCard = {
  remove(): void
  /** popup を開けなかったときに、代わりの操作を伝える */
  showOpenFailure(): void
}

export function mountPromptCard(
  doc: Document,
  serviceName: string,
  onAction: (action: PromptAction) => void,
): PromptCard {
  const host = doc.createElement('div')
  const root = host.attachShadow({ mode: 'closed' })
  // <style> はページの CSP で止められることがあるため、CSSOM で渡す
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(CSS)
  root.adoptedStyleSheets = [sheet]

  const section = doc.createElement('section')
  section.setAttribute('aria-label', 'seiton の同期の案内')
  const title = doc.createElement('strong')
  title.textContent = `${serviceName} のキーを seiton に同期しませんか`
  const body = doc.createElement('p')
  body.setAttribute('role', 'status')
  body.textContent = '同期するものは、差分を見て選べます。'

  const button = (label: string, className: string, action: PromptAction) => {
    const el = doc.createElement('button')
    el.type = 'button'
    el.className = className
    el.textContent = label
    el.addEventListener('click', (event) => {
      if (event.isTrusted) onAction(action)
    })
    return el
  }
  const actions = doc.createElement('div')
  actions.append(
    button('同期を確認', 'primary', 'open'),
    button('閉じる', '', 'snooze'),
    button('このページでは表示しない', 'link', 'hide'),
  )
  section.append(title, body, actions)
  root.append(section)
  // SPA が body の中を描き直しても消えないよう、html の直下に置く
  doc.documentElement.append(host)

  return {
    remove: () => host.remove(),
    showOpenFailure: () => {
      body.textContent = 'ツールバーにある緑の seiton sync のアイコンを押してください。'
    },
  }
}
