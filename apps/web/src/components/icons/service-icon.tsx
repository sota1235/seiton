import type { ComponentType, SVGProps } from 'react'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { DatadogIcon } from './datadog-icon'
import { IntegrationIcon } from './integration-icon'
import { NotionIcon } from './notion-icon'
import { SeitonIcon } from './seiton-icon'
import { SentryIcon } from './sentry-icon'
import { SlackIcon } from './slack-icon'
import { StripeIcon } from './stripe-icon'

// サービスプリセット（packages/db/src/seeds/service-presets-catalog.ts）の name は
// INTEGRATION_TYPE_LABELS の表示名と一致しているため、逆引きでタイプに解決する。
// Map なのでプロトタイプ継承キー（'constructor' 等のサービス名）を誤って拾わない
const SERVICE_NAME_TO_TYPE = new Map(
  Object.entries(INTEGRATION_TYPE_LABELS).map(([type, label]) => [label, type]),
)

// インテグレーションのないプリセットサービスのアイコン。キーはプリセットの name と一致させる
const SERVICE_ICON_COMPONENTS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  Slack: SlackIcon,
  Stripe: StripeIcon,
  Notion: NotionIcon,
  Sentry: SentryIcon,
  Datadog: DatadogIcon,
  seiton: SeitonIcon,
}

type ServiceIconProps = {
  serviceName: string
  className?: string
}

export function ServiceIcon({ serviceName, className = 'w-4 h-4' }: ServiceIconProps) {
  const type = SERVICE_NAME_TO_TYPE.get(serviceName)
  if (type) return <IntegrationIcon type={type} className={className} />

  if (!Object.hasOwn(SERVICE_ICON_COMPONENTS, serviceName)) return null
  const Icon = SERVICE_ICON_COMPONENTS[serviceName]!
  return <Icon className={`${className} shrink-0`} />
}
