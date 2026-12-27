import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Button } from '@/components/ui/button'
import { LeakPlacesSection } from './leak-places-section'

const place = {
  id: 'place-1',
  repository: 'example-inc/backend',
  repositoryHost: 'github.com',
  path: '.env.production',
  line: 12,
  commitSha: '48aa0c3'.padEnd(40, '0'),
  firstDetectedAt: '2026-12-25T00:00:00Z',
}

const meta = {
  title: 'Dashboard/Inbox/LeakPlacesSection',
  component: LeakPlacesSection,
  tags: ['autodocs'],
  args: {
    description: '今も使えるキーです。ファイルを消しても Git の履歴に残るため、発行元で失効させてください。',
    actions: <Button size="sm">対応不要にする</Button>,
    leak: {
      dismissal: null,
      places: [
        place,
        {
          ...place,
          id: 'place-2',
          // 書式の分からないホストは、リンクにしない
          repositoryHost: 'git.example.com',
          repository: 'example-inc/infra-tools',
          path: 'scripts/legacy/deployment/production/upload-assets-to-the-content-delivery-network.sh',
        },
      ],
    },
  },
} satisfies Meta<typeof LeakPlacesSection>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Dismissed: Story = {
  args: {
    actions: <Button size="sm">対応不要を取り消す</Button>,
    leak: {
      places: [place],
      dismissal: {
        reason: 'accepted',
        note: '月末に廃止するため、それまでは監視で対応する',
        dismissedByName: '佐藤 花子',
        dismissedAt: '2026-12-26T00:00:00Z',
      },
    },
  },
}
