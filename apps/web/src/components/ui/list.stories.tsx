import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Badge } from './badge'
import { Button } from './button'
import { List, ListRow } from './list'
import { Section } from './section'

const meta = {
  title: 'UI/List',
  component: ListRow,
  subcomponents: { List },
  tags: ['autodocs'],
  args: { href: '/integrations/1', title: '本番の GitHub' },
} satisfies Meta<typeof ListRow>

export default meta
type Story = StoryObj<typeof meta>

/** 正常な行にはバッジを付けず、対応が必要な行だけに付ける */
export const Default: Story = {
  render: () => (
    <List>
      <ListRow
        href="/integrations/1"
        title="本番の GitHub"
        description="GitHub"
        meta="2026/12/27 10:00"
        actions={<Button size="sm">スキャン実行</Button>}
      />
      <ListRow
        href="/integrations/2"
        title="検証用の Cloudflare"
        badge={<Badge tone="warning">認証情報未設定</Badge>}
        description="Cloudflare"
        meta="未スキャン"
      />
    </List>
  ),
}

/** Section の中では枠を重ねず、端から端まで行を広げる */
export const InSection: Story = {
  render: () => (
    <Section title="紐付けされた Location">
      <List inSection>
        <ListRow href="/inventory/1" title="DEPLOY_TOKEN" description="GitHub / my-org/api" />
        <ListRow href="/inventory/2" title="STRIPE_KEY" description="GitHub / my-org/web" />
      </List>
    </Section>
  ),
}
