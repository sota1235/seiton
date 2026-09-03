import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { IntegrationIcon } from './integration-icon'

// サービスプリセット（packages/db/src/seeds/service-presets-catalog.ts）の name は
// INTEGRATION_TYPE_LABELS の表示名と一致しているため、逆引きでタイプに解決する。
// Map なのでプロトタイプ継承キー（'constructor' 等のサービス名）を誤って拾わない
const SERVICE_NAME_TO_TYPE = new Map(
  Object.entries(INTEGRATION_TYPE_LABELS).map(([type, label]) => [label, type]),
)

type ServiceIconProps = {
  serviceName: string
  className?: string
}

export function ServiceIcon({ serviceName, className }: ServiceIconProps) {
  const type = SERVICE_NAME_TO_TYPE.get(serviceName)
  if (!type) return null
  return <IntegrationIcon type={type} className={className} />
}
