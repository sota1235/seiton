import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeadlineDmSection } from './deadline-dm-section'

const meta = {
  title: 'Dashboard/Settings/DeadlineDmSection',
  component: DeadlineDmSection,
  tags: ['autodocs'],
  args: { initialEnabled: false, canManage: true },
} satisfies Meta<typeof DeadlineDmSection>

export default meta
type Story = StoryObj<typeof meta>

export const Disabled: Story = {}
export const Enabled: Story = { args: { initialEnabled: true } }
/** admin 以外には、切り替えるボタンを出さない */
export const ReadOnly: Story = { args: { canManage: false } }
