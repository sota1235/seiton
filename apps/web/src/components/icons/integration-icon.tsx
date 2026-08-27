import type { ComponentType, SVGProps } from 'react'
import type { IntegrationType } from '@seiton/shared'
import { cn } from '@/lib/utils'
import { AWSIcon } from './aws-icon'
import { CloudflareIcon } from './cloudflare-icon'
import { GitHubIcon } from './github-icon'
import { GoogleCloudIcon } from './google-cloud-icon'
import { OnePasswordIcon } from './onepassword-icon'

export const INTEGRATION_ICON_COMPONENTS: Record<
  IntegrationType,
  ComponentType<SVGProps<SVGSVGElement>>
> = {
  github: GitHubIcon,
  gcp: GoogleCloudIcon,
  aws: AWSIcon,
  cloudflare: CloudflareIcon,
  onepassword: OnePasswordIcon,
}

type IntegrationIconProps = {
  /** DB 由来の値をそのまま渡せるよう string を受け、未知の値は描画しない */
  type: string
  className?: string
  /** グレーアウト表示（切断済みなど非アクティブな状態向け） */
  muted?: boolean
}

export function IntegrationIcon({ type, className = 'w-4 h-4', muted = false }: IntegrationIconProps) {
  const Icon = INTEGRATION_ICON_COMPONENTS[type as IntegrationType]
  if (!Icon) return null
  return <Icon className={cn(className, muted && 'grayscale opacity-60')} />
}
