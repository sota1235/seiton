import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { BrandIcon } from './brand-icon'

const meta = {
  title: 'Components/BrandIcon',
  component: BrandIcon,
  tags: ['autodocs'],
  args: { size: 112 },
  decorators: [(Story) => <div className="bg-page p-6"><Story /></div>],
} satisfies Meta<typeof BrandIcon>

export default meta
type Story = StoryObj<typeof meta>

/** ロゴ・ログイン画面 */
export const Sorting: Story = {}

/** Task が残っている */
export const Messy: Story = { args: { variant: 'messy', size: 56 } }

/** Task が 0 件 */
export const Tidy: Story = { args: { variant: 'tidy', size: 144 } }
