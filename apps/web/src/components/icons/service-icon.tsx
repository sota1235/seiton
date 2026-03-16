import type { ComponentType, SVGProps } from 'react'
import { GitHubIcon } from './github-icon'
import { GoogleCloudIcon } from './google-cloud-icon'

const SERVICE_ICON_MAP: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  GitHub: GitHubIcon,
  'Google Cloud': GoogleCloudIcon,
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
