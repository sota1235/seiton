import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AnthropicCredentialForm } from './credential-forms'

const render = (keylessEnabled: boolean) =>
  renderToStaticMarkup(
    <AnthropicCredentialForm
      onSubmit={() => {}}
      isSaving={false}
      error={null}
      submitLabel="接続する"
      keylessEnabled={keylessEnabled}
    />,
  )

// E2E はキーレスを有効にした環境で動かすため、既定（無効）の表示はここで確かめる
describe('AnthropicCredentialForm', () => {
  it('キーレスが無効な環境では、認証方式を出さず Admin API Key の入力だけを出す', () => {
    const html = render(false)
    expect(html).not.toContain('キーレス')
    expect(html).not.toContain('type="radio"')
    expect(html).toContain('sk-ant-admin01-...')
  })

  it('キーレスが有効な環境では、方式を選ぶまで入力欄を出さない', () => {
    const html = render(true)
    expect(html).toContain('キーレス（推奨）')
    expect(html).not.toContain('sk-ant-admin01-...')
  })
})
