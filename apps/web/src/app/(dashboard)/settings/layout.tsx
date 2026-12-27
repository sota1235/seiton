import { Page, PageHeader } from '@/components/ui/page'
import { SettingsTabs } from './components/settings-tabs'

/** 設定の共通枠。見出しとタブを描画し、各タブのページを children として受ける */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Page>
      <PageHeader title="Settings" />
      <SettingsTabs />
      <div className="space-y-6">{children}</div>
    </Page>
  )
}
