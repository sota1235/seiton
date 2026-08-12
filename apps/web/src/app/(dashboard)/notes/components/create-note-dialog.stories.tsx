import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CreateNoteDialog } from './create-note-dialog'

const meta = {
  title: 'Dashboard/Notes/CreateNoteDialog',
  component: CreateNoteDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof CreateNoteDialog>

export default meta
type Story = StoryObj<typeof meta>

const templates = [
  {
    id: 'tpl-default',
    name: '標準テンプレート',
    body: '## 概要\n\n## 影響範囲\n\n## Revoke / ローテーション手順\n1.\n\n## 関連リンク\n- Runbook:\n',
  },
  {
    id: 'tpl-1',
    name: '監査用テンプレート',
    body: '## 監査観点\n\n## 対象キー\n',
  },
]

export const Open: Story = {
  args: {
    open: true,
    templates,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: false,
  },
}

export const Submitting: Story = {
  args: {
    open: true,
    templates,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: true,
  },
}

export const Closed: Story = {
  args: {
    open: false,
    templates,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: false,
  },
}
