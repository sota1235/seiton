import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { EditableField } from './editable-field'

const meta = {
  title: 'Dashboard/Inventory/Detail/EditableField',
  component: EditableField,
  tags: ['autodocs'],
  args: {
    onSave: fn(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-md p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EditableField>

export default meta
type Story = StoryObj<typeof meta>

export const WithValue: Story = {
  args: {
    value: 'CI/CD デプロイ用',
  },
}

export const EmptyValue: Story = {
  args: {
    value: null,
    placeholder: '未設定',
  },
}
