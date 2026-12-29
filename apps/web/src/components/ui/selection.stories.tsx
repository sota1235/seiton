import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Button } from './button'
import { SelectionBar } from './selection'

const meta = {
  title: 'UI/SelectionBar',
  component: SelectionBar,
  tags: ['autodocs'],
  args: { selectedCount: 0, selectableCount: 12, onToggleAll: () => {} },
} satisfies Meta<typeof SelectionBar>

export default meta
type Story = StoryObj<typeof meta>

export const NotSelected: Story = {}

export const PartiallySelected: Story = {
  args: { selectedCount: 3, children: <Button size="sm" variant="primary">3 件の Issue を作成</Button> },
}

export const Running: Story = {
  args: { selectedCount: 3, disabled: true, children: <Button size="sm">中止する</Button> },
}
