import { EXTENSION_DOWNLOAD_PAGE_PATH, isScannableIntegrationType } from '@seiton/shared'

export const SCAN_INTEGRATIONS_PATH = '/integrations'
export const ISSUE_INTEGRATIONS_PATH = '/integrations/issues'
export const EXTENSION_PATH = EXTENSION_DOWNLOAD_PAGE_PATH

/** その種別の接続が並ぶ一覧のパス。詳細から戻るときと、切断した後に使う */
export function integrationsPathOf(type: string): string {
  return isScannableIntegrationType(type) ? SCAN_INTEGRATIONS_PATH : ISSUE_INTEGRATIONS_PATH
}
