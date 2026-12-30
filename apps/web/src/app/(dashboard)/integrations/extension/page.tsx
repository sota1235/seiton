import { Page, PageHeader } from '@/components/ui/page'
import { readExtensionVersion } from '@/lib/extension-package'
import { ExtensionDownloadSection } from '../components/extension-download-section'
import { IntegrationsTabs } from '../components/integrations-tabs'

// 同梱している zip は実行時に読む。ビルド時に固定すると、後から入れた zip とバージョンがずれる
export const dynamic = 'force-dynamic'

/** Chrome 拡張の配布（docs/specs/spec-extension-sync.md §6） */
export default async function ExtensionPage() {
  return (
    <Page>
      <PageHeader title="Integrations" />
      <IntegrationsTabs current="extension" />
      <ExtensionDownloadSection version={await readExtensionVersion()} />
    </Page>
  )
}
