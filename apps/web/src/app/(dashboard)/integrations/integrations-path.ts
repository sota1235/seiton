import { isScannableIntegrationType } from '@seiton/shared'

export const SCAN_INTEGRATIONS_PATH = '/integrations'
export const ISSUE_INTEGRATIONS_PATH = '/integrations/issues'

/** その種別の接続が並ぶ一覧のパス。詳細から戻るときと、切断した後に使う */
export function integrationsPathOf(type: string): string {
  return isScannableIntegrationType(type) ? SCAN_INTEGRATIONS_PATH : ISSUE_INTEGRATIONS_PATH
}
