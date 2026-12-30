import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Plus } from 'lucide-react'
import { BrandIcon } from '@/components/icons/brand-icon'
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
    <Page>
      <PageHeader title="Integrations" />
      <p className="text-sm">ページの中身</p>
    </Page>
  ),
}

/** Task が残っているとき */
export const WithImage: Story = {
  render: () => (
    <Page>
      <PageHeader title="Task" image={<BrandIcon variant="messy" size={56} className="sm:-my-3" />} />
      <p className="text-sm">ページの中身</p>
    </Page>
  ),
}
