import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ServiceIcon } from '@/components/icons'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'

const meta = {
  title: 'Components/Icons/ServiceIcon',
  component: ServiceIcon,
  tags: ['autodocs'],
  args: { serviceName: 'Sentry', className: 'w-6 h-6' },
} satisfies Meta<typeof ServiceIcon>

export default meta
type Story = StoryObj<typeof meta>

export const Sentry: Story = {}

/** カスタムサービスなど、アイコンのない名前は何も描画しない */
export const UnknownService: Story = {
  args: { serviceName: 'My Custom Service' },
}

const PRESET_NAMES = [
  ...Object.values(INTEGRATION_TYPE_LABELS),
  'Slack',
  'Stripe',
  'Notion',
  'Sentry',
  'Datadog',
  'LaunchDarkly',
  'Zendesk',
  'Braze',
  'Netlify',
  'Elastic Cloud',
  'Atlassian',
  'Box',
  'App Store Connect',
  'SendGrid',
  'PagerDuty',
  'Apple Developer',
  'seiton',
]

/** プリセットサービスの一覧 */
export const AllPresets: Story = {
  render: () => (
    <div className="space-y-2">
      {PRESET_NAMES.map((name) => (
        <div key={name} className="flex items-center gap-4 text-sm">
          <ServiceIcon serviceName={name} />
          <ServiceIcon serviceName={name} className="w-6 h-6" />
          <span>{name}</span>
        </div>
      ))}
    </div>
  ),
}
