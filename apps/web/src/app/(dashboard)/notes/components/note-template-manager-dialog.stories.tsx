import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteTemplateManagerDialog } from './note-template-manager-dialog'

const meta = {
  title: 'Dashboard/Notes/NoteTemplateManagerDialog',
  component: NoteTemplateManagerDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof NoteTemplateManagerDialog>

export default meta
type Story = StoryObj<typeof meta>

const templates = [
  {
    id: 'tpl-default',
    name: '標準テンプレート',
    body: '## 概要\n\n## 影響範囲\n\n## Revoke / ローテーション手順\n1.\n',
  },
  {
    id: 'tpl-1',
    name: '監査用テンプレート',
    body: '## 監査観点\n\n## 対象キー\n',
  },
  {
    id: 'tpl-2',
    name: '引き継ぎ用テンプレート',
    body: '## 引き継ぎ元\n\n## 対応期限\n',
  },
]

export const Default: Story = {
  args: {
    open: true,
    templates,
    onClose: () => {},
    onCreate: async () => true,
    onUpdate: async () => true,
    onDelete: async () => {},
    isSubmitting: false,
  },
}

export const Empty: Story = {
  args: {
    ...Default.args,
    templates: [],
  },
}
