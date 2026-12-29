import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Plus } from 'lucide-react'
import { Button } from './button'
import { Page, PageHeader } from './page'

const meta = {
  title: 'UI/Page',
  component: Page,
  subcomponents: { PageHeader },
  tags: ['autodocs'],
  args: { children: null },
} satisfies Meta<typeof Page>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <Page>
      <PageHeader
        title="Teams"
        actions={
          <>
            <Button>GitHub から同期</Button>
            <Button variant="primary" icon={<Plus />}>
              チームを作成
            </Button>
          </>
        }
      />
      <p className="text-sm">ページの中身</p>
    </Page>
  ),
}

export const TitleOnly: Story = {
  render: () => (
    <Page width="wide">
      <PageHeader title="Integrations" />
      <p className="text-sm">列の多い表を置くページ</p>
    </Page>
  ),
}
