import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PRESET_SERVICES } from '../../../../../packages/db/src/seeds/service-presets-catalog'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { IntegrationIcon, ServiceIcon } from '.'

// 単一ソース（INTEGRATION_TYPE_LABELS）からテストケースを導出する。
// 種別の追加・表示名の変更がアイコン解決から漏れた場合にここで検出される
const TYPE_LABEL_PAIRS = Object.entries(INTEGRATION_TYPE_LABELS)

// Object.prototype から継承されるキー。素のオブジェクトルックアップだと
// truthy な関数等を拾って描画クラッシュするため、明示的に回帰テストする
const PROTOTYPE_KEYS = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']

describe('IntegrationIcon', () => {
  it.each(TYPE_LABEL_PAIRS)('%s のアイコンを描画する', (type) => {
    const html = renderToStaticMarkup(<IntegrationIcon type={type} />)
    expect(html).toContain('<svg')
    expect(html).toContain('aria-hidden="true"')
  })

  it('未知のタイプは何も描画しない', () => {
    expect(renderToStaticMarkup(<IntegrationIcon type="unknown" />)).toBe('')
  })

  it.each(PROTOTYPE_KEYS)('プロトタイプ継承キー %s は何も描画しない', (key) => {
    expect(renderToStaticMarkup(<IntegrationIcon type={key} />)).toBe('')
  })

  it('muted 指定でグレーアウト用のクラスを付与する', () => {
    const html = renderToStaticMarkup(<IntegrationIcon type="github" muted />)
    expect(html).toContain('grayscale')
    expect(html).toContain('opacity-60')
  })

  it('className でサイズを上書きできる', () => {
    const html = renderToStaticMarkup(<IntegrationIcon type="github" className="w-6 h-6" />)
    expect(html).toContain('w-6 h-6')
  })
})

describe('ServiceIcon', () => {
  // プリセットを追加したときにアイコンの設定漏れを検出する
  it.each(PRESET_SERVICES.map((s) => s.name))('プリセット %s にアイコンがある', (name) => {
    const html = renderToStaticMarkup(<ServiceIcon serviceName={name} />)
    expect(html).toContain('<svg')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('w-4 h-4')
  })

  it.each(TYPE_LABEL_PAIRS)('プリセットサービス %s（%s）のアイコンを描画する', (_type, name) => {
    const html = renderToStaticMarkup(<ServiceIcon serviceName={name} />)
    expect(html).toContain('<svg')
  })

  it('未知のサービス名（カスタムサービス）は何も描画しない', () => {
    expect(renderToStaticMarkup(<ServiceIcon serviceName="My Custom Service" />)).toBe('')
  })

  it.each(PROTOTYPE_KEYS)('プロトタイプ継承キーのサービス名 %s は何も描画しない', (key) => {
    expect(renderToStaticMarkup(<ServiceIcon serviceName={key} />)).toBe('')
  })

  it.each(TYPE_LABEL_PAIRS)(
    '%s はインテグレーション表示とサービス表示で同じアートワークになる',
    (type, name) => {
      const byType = renderToStaticMarkup(<IntegrationIcon type={type} />)
      const byName = renderToStaticMarkup(<ServiceIcon serviceName={name} />)
      expect(byName).toBe(byType)
    },
  )
})
