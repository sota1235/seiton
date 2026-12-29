import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CredentialStatusBadges } from './credential-status-badges'

describe('CredentialStatusBadges', () => {
  it('稼働中のときは何も出さない', () => {
    expect(renderToStaticMarkup(<CredentialStatusBadges credential={{ status: 'active' }} />)).toBe('')
  })

  it('該当する状態をすべて並べる', () => {
    const html = renderToStaticMarkup(
      <CredentialStatusBadges credential={{ status: 'archived', issuerStatus: 'expired' }} />,
    )
    expect(html).toContain('アーカイブ済み')
    expect(html).toContain('失効済み（発行元）')
    expect(html).not.toContain('稼働中')
  })
})
