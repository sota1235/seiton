import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { IntegrationType } from '@seiton/shared'
import { IntegrationIcon, ServiceIcon } from '.'

const ALL_TYPES: IntegrationType[] = ['github', 'gcp', 'aws', 'cloudflare', 'onepassword']

// インテグレーションタイプとサービスプリセット名の対応
// （packages/db/src/seeds/service-presets-catalog.ts の integrationType / name と一致）
const TYPE_TO_SERVICE_NAME: Record<IntegrationType, string> = {
  github: 'GitHub',
  gcp: 'Google Cloud',
  aws: 'AWS',
  cloudflare: 'Cloudflare',
  onepassword: '1Password',
}

describe('IntegrationIcon', () => {
  it.each(ALL_TYPES)('%s のアイコンを描画する', (type) => {
    const html = renderToStaticMarkup(<IntegrationIcon type={type} />)
    expect(html).toContain('<svg')
    expect(html).toContain('aria-hidden="true"')
  })

  it('未知のタイプは何も描画しない', () => {
    expect(renderToStaticMarkup(<IntegrationIcon type="unknown" />)).toBe('')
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
  it.each(Object.values(TYPE_TO_SERVICE_NAME))('プリセットサービス %s のアイコンを描画する', (name) => {
    const html = renderToStaticMarkup(<ServiceIcon serviceName={name} />)
    expect(html).toContain('<svg')
  })

  it('未知のサービス名（カスタムサービス）は何も描画しない', () => {
    expect(renderToStaticMarkup(<ServiceIcon serviceName="My Custom Service" />)).toBe('')
  })

  it.each(ALL_TYPES)(
    '%s はインテグレーション表示とサービス表示で同じアートワークになる',
    (type) => {
      const byType = renderToStaticMarkup(<IntegrationIcon type={type} />)
      const byName = renderToStaticMarkup(
        <ServiceIcon serviceName={TYPE_TO_SERVICE_NAME[type]} />,
      )
      expect(byName).toBe(byType)
    },
  )
})
