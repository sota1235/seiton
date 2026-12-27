import type { ComponentType, SVGProps } from 'react'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
import { AppStoreConnectIcon } from './app-store-connect-icon'
import { AppleDeveloperIcon } from './apple-developer-icon'
import { AtlassianIcon } from './atlassian-icon'
import { BoxIcon } from './box-icon'
import { BrazeIcon } from './braze-icon'
import { DatadogIcon } from './datadog-icon'
import { ElasticCloudIcon } from './elastic-cloud-icon'
import { IntegrationIcon } from './integration-icon'
import { LaunchDarklyIcon } from './launchdarkly-icon'
import { NetlifyIcon } from './netlify-icon'
import { NotionIcon } from './notion-icon'
import { PagerDutyIcon } from './pagerduty-icon'
import { SeitonIcon } from './seiton-icon'
import { SendGridIcon } from './sendgrid-icon'
import { SentryIcon } from './sentry-icon'
import { SlackIcon } from './slack-icon'
import { StripeIcon } from './stripe-icon'
import { ZendeskIcon } from './zendesk-icon'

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
  LaunchDarkly: LaunchDarklyIcon,
  Zendesk: ZendeskIcon,
  Braze: BrazeIcon,
  Netlify: NetlifyIcon,
  'Elastic Cloud': ElasticCloudIcon,
  Atlassian: AtlassianIcon,
  Box: BoxIcon,
  'App Store Connect': AppStoreConnectIcon,
  SendGrid: SendGridIcon,
  PagerDuty: PagerDutyIcon,
  'Apple Developer': AppleDeveloperIcon,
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
