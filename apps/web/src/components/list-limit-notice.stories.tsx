import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ListLimitNotice } from './list-limit-notice'

const meta = {
  title: 'Components/ListLimitNotice',
  component: ListLimitNotice,
  tags: ['autodocs'],
} satisfies Meta<typeof ListLimitNotice>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = { args: { count: 1000 } }
