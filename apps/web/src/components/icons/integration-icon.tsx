import type { ComponentType, SVGProps } from 'react'
import type { IntegrationType } from '@seiton/shared'
import { AnthropicIcon } from './anthropic-icon'
import { AWSIcon } from './aws-icon'
import { CloudflareIcon } from './cloudflare-icon'
import { DevinIcon } from './devin-icon'
import { GitHubIcon } from './github-icon'
import { GoogleCloudIcon } from './google-cloud-icon'
import { OnePasswordIcon } from './onepassword-icon'
import { OpenAIIcon } from './openai-icon'

const INTEGRATION_ICON_COMPONENTS: Record<
  IntegrationType,
  ComponentType<SVGProps<SVGSVGElement>>
> = {
  github: GitHubIcon,
  gcp: GoogleCloudIcon,
  aws: AWSIcon,
  cloudflare: CloudflareIcon,
  onepassword: OnePasswordIcon,
  anthropic: AnthropicIcon,
  github_issues: GitHubIcon,
  openai: OpenAIIcon,
  devin: DevinIcon,
}

type IntegrationIconProps = {
  /** DB 由来の値をそのまま渡せるよう string を受け、未知の値は描画しない */
  type: string
  className?: string
  /** グレーアウト表示（切断済みなど非アクティブな状態向け） */
  muted?: boolean
}

export function IntegrationIcon({ type, className = 'w-4 h-4', muted = false }: IntegrationIconProps) {
  // 'constructor' 等のプロトタイプ継承キーを Icon として拾わないよう、自身のキーに限定する
  if (!Object.hasOwn(INTEGRATION_ICON_COMPONENTS, type)) return null
  const Icon = INTEGRATION_ICON_COMPONENTS[type as IntegrationType]
  // shrink-0: flex コンテナ内で長い名前と幅を取り合ってもアイコンが潰れないようにする
  return <Icon className={muted ? `${className} shrink-0 grayscale opacity-60` : `${className} shrink-0`} />
}
