import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Button } from './button'
import { Section } from './section'

const meta = {
  title: 'UI/Section',
  component: Section,
  tags: ['autodocs'],
  args: { title: 'メモ', children: <p className="text-sm">本番の決済で使う Credential をまとめています。</p> },
} satisfies Meta<typeof Section>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithActions: Story = { args: { actions: <Button size="sm">編集</Button> } }
