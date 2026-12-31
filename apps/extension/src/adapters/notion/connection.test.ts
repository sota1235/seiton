import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { notionAdapter } from './index'
import { notionConnectionAdapter } from './connection'

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__')
const PAGE_URL = 'https://app.notion.com/developers/connections/00000000-0000-0000-0000-000000000001'

function load(name: string, pageUrl = `${PAGE_URL}?spaceId=space-1`): Document {
  ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(pageUrl)
  document.body.innerHTML = readFileSync(join(fixturesDir, name), 'utf-8')
  return document
}
const FIXTURE = 'developers-connection-detail-v1.html'

describe('notionConnectionAdapter', () => {
  it('名前・ワークスペース・詳細ページの URL を読み取る', () => {
    expect(notionConnectionAdapter.extract(load(FIXTURE))).toEqual({
      ok: true,
      source: 'notion',
      warnings: [],
      credentials: [
        {
          externalId: 'Acme Inc/CI Deploy Bot',
          displayName: 'CI Deploy Bot',
          keyTypeName: 'Internal Integration Secret',
          identifierHint: null,
          configUrl: `${PAGE_URL}?spaceId=space-1`,
          metadata: { workspace: 'Acme Inc' },
        },
      ],
    })
  })

  it('一覧と同じ source と externalId になる（違うと別のキーとして扱われる）', () => {
    const list = notionAdapter.extract(load('developers-connections-v1.html', 'https://app.notion.com/developers/connections'))
    if (!list.ok) throw new Error('一覧を読み取れない')
    const target = list.credentials[0]!

    const doc = load(FIXTURE)
    doc.querySelector('h1')!.textContent = target.displayName
    const workspace = Array.from(doc.querySelectorAll('div')).find((el) => el.textContent === 'Acme Inc')!
    workspace.textContent = target.metadata['workspace']!
    const detail = notionConnectionAdapter.extract(doc)

    expect(detail).toMatchObject({ ok: true, credentials: [{ externalId: target.externalId }] })
    expect(detail.ok && detail.source).toBe(list.source ?? notionAdapter.id)
  })

  it('URL から spaceId 以外のクエリ・hash・末尾のスラッシュを除く（開き方の違いで差分にしない）', () => {
    const result = notionConnectionAdapter.extract(load(FIXTURE, `${PAGE_URL}/?pvs=4&spaceId=space-1#top`))
    expect(result).toMatchObject({ credentials: [{ configUrl: `${PAGE_URL}?spaceId=space-1` }] })
  })

  it('www.notion.so で開いても、一覧・詳細とも app.notion.com の URL にする', () => {
    const www = 'https://www.notion.so/developers/connections'
    expect(notionConnectionAdapter.extract(load(FIXTURE, `${www}/id-1`))).toMatchObject({
      credentials: [{ configUrl: 'https://app.notion.com/developers/connections/id-1' }],
    })
    const list = notionAdapter.extract(load('developers-connections-v1.html', `${www}?spaceId=1`))
    expect(list.ok && list.credentials[0]!.configUrl).toBe('https://app.notion.com/developers/connections?spaceId=1')
  })

  it('設定の中にメールアドレスの入力欄があっても、ログインページとみなさない', () => {
    const doc = load(FIXTURE)
    doc.querySelector('section')!.insertAdjacentHTML('beforeend', '<input type="email">')
    expect(notionConnectionAdapter.extract(doc)).toMatchObject({ ok: true })
  })

  it('名前が複数のテキストに分かれていても、一覧と同じく最初のものを使う', () => {
    const doc = load(FIXTURE)
    doc.querySelector('h1')!.innerHTML = '<span>Deploy</span><span>Bot</span>'
    expect(notionConnectionAdapter.extract(doc)).toMatchObject({ credentials: [{ externalId: 'Acme Inc/Deploy' }] })
  })

  it('表示中のトークンも、入力欄の値も出力に含めない', () => {
    const output = JSON.stringify(notionConnectionAdapter.extract(load(FIXTURE)))
    expect(output).not.toContain('ntn_')
    expect(output).not.toContain('編集中の名前')
  })

  it('ワークスペースの欄がなければ、後ろのトークンの欄を読まずに失敗する', () => {
    const doc = load(FIXTURE)
    const labels = doc.querySelectorAll('label')
    labels[1]!.parentElement!.remove()
    labels[2]!.parentElement!.remove()

    const result = notionConnectionAdapter.extract(doc)

    expect(result).toMatchObject({ ok: false, error: 'PARSE_FAILED', hint: expect.stringContaining('ワークスペース') })
    expect(JSON.stringify(result)).not.toContain('ntn_')
  })

  it('ワークスペースの位置にトークンが出ても読まない', () => {
    const doc = load(FIXTURE)
    const workspace = Array.from(doc.querySelectorAll('div')).find((el) => el.textContent === 'Acme Inc')!
    for (const text of ['ntn_000000000000000000000000000000000000000000'.replace(/0/g, 'A'), '••••••••']) {
      workspace.textContent = text
      expect(notionConnectionAdapter.extract(doc)).toMatchObject({ ok: false, error: 'PARSE_FAILED' })
    }
  })

  it('値の後にボタンが並ぶ欄は、キーと分からない形の値でもワークスペースとみなさない', () => {
    const doc = load(FIXTURE)
    const field = doc.querySelectorAll('label')[1]!.nextElementSibling!
    field.innerHTML = '<div>opaque-value</div><div role="button" aria-label="コピー"></div>'
    expect(notionConnectionAdapter.extract(doc)).toMatchObject({ ok: false, error: 'PARSE_FAILED' })
  })

  it('ほかのタブを開いているときは、設定タブを開くよう案内する', () => {
    const doc = load(FIXTURE)
    doc.querySelectorAll('section').forEach((section) => section.remove())
    expect(notionConnectionAdapter.extract(doc)).toMatchObject({ ok: false, hint: expect.stringContaining('「設定」タブ') })
  })

  it('ログインページでは NOT_LOGGED_IN を返す', () => {
    expect(notionConnectionAdapter.extract(load('login-page.html'))).toMatchObject({ ok: false, error: 'NOT_LOGGED_IN' })
  })
})
