import type { ComponentType, SVGProps } from 'react'
import { AWSIcon } from './aws-icon'
import { CloudflareIcon } from './cloudflare-icon'
import { GitHubIcon } from './github-icon'
import { GoogleCloudIcon } from './google-cloud-icon'
import { OnePasswordIcon } from './onepassword-icon'

// キーはサービスプリセット（packages/db/src/seeds/service-presets-catalog.ts）の name と一致させる
const SERVICE_ICON_MAP: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  GitHub: GitHubIcon,
  'Google Cloud': GoogleCloudIcon,
  AWS: AWSIcon,
  Cloudflare: CloudflareIcon,
  '1Password': OnePasswordIcon,
}

type ServiceIconProps = {
  serviceName: string
  className?: string
}

export function ServiceIcon({ serviceName, className = 'w-4 h-4' }: ServiceIconProps) {
  const Icon = SERVICE_ICON_MAP[serviceName]
  if (!Icon) return null
  return <Icon className={className} />
}
