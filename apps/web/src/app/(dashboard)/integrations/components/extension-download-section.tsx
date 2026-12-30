import { Download } from 'lucide-react'
import { DocsLink } from '@/components/docs-link'
import { buttonClass } from '@/components/ui/button'
import { Section } from '@/components/ui/section'

/** `pnpm extension:package` が apps/web/public/extension/ に作る zip */
const EXTENSION_ZIP_URL = '/extension/seiton-sync.zip'

export type ExtensionDownloadSectionProps = {
  /** 配布している拡張のバージョン。この環境に同梱していなければ null */
  version: string | null
}

export function ExtensionDownloadSection({ version }: ExtensionDownloadSectionProps) {
  return (
    <Section title="seiton sync">
      <div className="space-y-4 text-sm">
        <p>Notion のように自動でスキャンできないサービスの管理画面から、Credential を取り込みます。</p>
        {version === null ? (
          <p className="text-muted-foreground">この環境では拡張を配布していません。seiton の管理者に確認してください。</p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={EXTENSION_ZIP_URL} download className={buttonClass({ variant: 'primary' })}>
              <Download className="h-4 w-4" aria-hidden="true" />
              拡張をダウンロード
            </a>
            <span className="text-muted-foreground">バージョン {version}</span>
          </div>
        )}
        <DocsLink slug="integrations/chrome-extension" label="インストールと更新の手順" />
      </div>
    </Section>
  )
}
