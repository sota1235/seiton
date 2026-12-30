import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { notionAdapter } from './index'

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__')

// configUrl は表示中ページの Origin で相対 href を解決するため、fixture ごとにページ URL を設定する
function loadFixture(name: string, pageUrl = 'https://www.notion.so/my-integrations'): Document {
  ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(pageUrl)
  const html = readFileSync(join(fixturesDir, name), 'utf-8')
  document.body.innerHTML = html
  return document
}

describe('notionAdapter', () => {
  it('My integrations ページから credential 候補を抽出する', () => {
    const result = notionAdapter.extract(loadFixture('my-integrations-v1.html'))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credentials).toHaveLength(3)
    expect(result.credentials[0]).toEqual({
      externalId: '11111111-2222-3333-4444-555555555555',
      displayName: 'CI Deploy Bot',
      keyTypeName: 'Internal Integration Secret',
      identifierHint: '3kfa',
      configUrl: 'https://www.notion.so/my-integrations/internal/11111111-2222-3333-4444-555555555555',
      metadata: {},
    })
    expect(result.credentials[1]).toMatchObject({
      externalId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      displayName: 'Wiki Sync',
      identifierHint: 'abcd',
    })
    // ヒント表示のないカードは identifierHint: null で抽出される
    expect(result.credentials[2]).toMatchObject({
      externalId: '99999999-8888-7777-6666-555555555555',
      displayName: 'Analytics Reader',
      identifierHint: null,
    })
    expect(result.warnings).toEqual([])
    // 現行のページとは ID の作り方が違うため、source を分ける
    expect(result.source).toBe('notion-links')
  })

  it('現行の Connections ページ（テーブル構造）から抽出する', () => {
    const result = notionAdapter.extract(
      loadFixture('developers-connections-v1.html', 'https://app.notion.com/developers/connections#main'),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credentials).toHaveLength(2)
    // DOM に ID がないため externalId は「ワークスペース/名前」、hint は null、
    // configUrl は一覧ページ（hash なし）
    expect(result.credentials[0]).toEqual({
      externalId: 'Example Workspace/CI Deploy Bot',
      displayName: 'CI Deploy Bot',
      keyTypeName: 'Internal Integration Secret',
      identifierHint: null,
      configUrl: 'https://app.notion.com/developers/connections',
      metadata: {
        workspace: 'Example Workspace',
        authType: 'アクセストークン',
        owner: 'Alice',
      },
      capabilities: ['コンテンツを読み取る、更新、挿入、ユーザー情報を読み取る'],
    })
    // OAuth 型・画像アバター（頭文字なし）の行
    expect(result.credentials[1]).toMatchObject({
      externalId: 'Another Workspace/Public Sync App',
      displayName: 'Public Sync App',
      keyTypeName: 'OAuth Access Token',
      metadata: { owner: 'Bob' },
    })
    expect(result.warnings).toEqual([])
  })

  it('1 文字の名前や、複数の符号位置からなる絵文字アイコンがあっても、名前を正しく読む', () => {
    loadFixture('developers-connections-v1.html', 'https://app.notion.com/developers/connections')
    // 1 行目は頭文字のアイコン、2 行目は画像のアイコン
    document.body.innerHTML = document.body.innerHTML
      .replace('CI Deploy Bot', 'A')
      .replace('Public Sync App', 'B')
      .replace('🏠', '⚙️')
      .replace('Another Workspace', '社')

    const result = notionAdapter.extract(document)

    expect(result.ok && result.credentials).toMatchObject([
      { externalId: 'Example Workspace/A', displayName: 'A', capabilities: ['コンテンツを読み取る、更新、挿入、ユーザー情報を読み取る'] },
      { externalId: '社/B', displayName: 'B', capabilities: ['コンテンツを読み取る'], metadata: { owner: 'Bob' } },
    ])
  })

  it('同じワークスペースに同名のインテグレーションがあれば、番号で区別してすべて抽出する', () => {
    loadFixture('developers-connections-v1.html', 'https://app.notion.com/developers/connections')
    const row = document.querySelector('tbody tr')!
    row.after(row.cloneNode(true))

    const result = notionAdapter.extract(document)

    expect(result.ok && result.credentials.map((c) => c.externalId)).toEqual([
      'Example Workspace/CI Deploy Bot',
      'Example Workspace/CI Deploy Bot#2',
      'Another Workspace/Public Sync App',
    ])
  })

  it('テーブルの行が壊れていても他の行は抽出する', () => {
    loadFixture('developers-connections-v1.html', 'https://app.notion.com/developers/connections')
    const tbody = document.querySelector('tbody')!
    tbody.insertAdjacentHTML('beforeend', '<tr><td><div></div></td><td></td><td></td><td></td><td></td></tr>')

    const result = notionAdapter.extract(document)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credentials).toHaveLength(2)
    expect(result.warnings).toHaveLength(1)
  })

  it('reveal 済みシークレット全文が DOM にあっても絶対に出力へ含めない（重要）', () => {
    const fullSecret = 'secret_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789Zz9x'
    const result = notionAdapter.extract(loadFixture('my-integrations-revealed-secret.html'))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    // マスク文字（•）を含まない表示はヒントとして拾わない
    expect(result.credentials[0]!.identifierHint).toBeNull()
    // 出力オブジェクト全体にシークレット全文・その断片（8文字以上）が含まれないこと
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain(fullSecret)
    expect(serialized).not.toContain(fullSecret.slice(7, 20))
  })

  it('インテグレーションが 0 件の場合 PARSE_FAILED を返す', () => {
    const result = notionAdapter.extract(loadFixture('my-integrations-empty.html'))

    expect(result).toMatchObject({ ok: false, error: 'PARSE_FAILED' })
  })

  it('ログイン画面では NOT_LOGGED_IN を返す', () => {
    const result = notionAdapter.extract(loadFixture('login-page.html'))

    expect(result).toMatchObject({ ok: false, error: 'NOT_LOGGED_IN' })
  })

  it('同じインテグレーションへの重複リンクは1件にまとめる', () => {
    document.body.innerHTML = `
      <ul>
        <li><a href="/my-integrations/internal/dup-1"><h3>Dup</h3></a></li>
        <li><a href="/my-integrations/internal/dup-1"><h3>Dup</h3></a></li>
      </ul>`

    const result = notionAdapter.extract(document)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credentials).toHaveLength(1)
  })

  it('壊れたカードは warning に落とし全体は成功させる（防御的パース）', () => {
    document.body.innerHTML = `
      <ul>
        <li><a href="/my-integrations/internal/ok-1"><h3>Good Card</h3></a></li>
        <li><a href="/my-integrations/internal/"><h3>Broken Card</h3></a></li>
      </ul>`

    const result = notionAdapter.extract(document)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.credentials).toHaveLength(1)
    expect(result.warnings).toHaveLength(1)
  })
})
