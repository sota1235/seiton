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
    id: 'preset-default',
    name: '標準テンプレート',
    body: '## 概要\n\n## 影響範囲\n\n## Revoke / ローテーション手順\n1.\n',
    isPreset: true,
  },
  {
    id: 'tpl-1',
    name: '監査用テンプレート',
    body: '## 監査観点\n\n## 対象キー\n',
    isPreset: false,
  },
  {
    id: 'tpl-2',
    name: '引き継ぎ用テンプレート',
    body: '## 引き継ぎ元\n\n## 対応期限\n',
    isPreset: false,
  },
]

export const Default: Story = {
  args: {
    open: true,
    templates,
    onClose: () => {},
    onCreate: async () => {},
    onUpdate: async () => {},
    onDelete: async () => {},
    isSubmitting: false,
  },
}

export const PresetOnly: Story = {
  args: {
    ...Default.args,
    templates: templates.slice(0, 1),
  },
}
