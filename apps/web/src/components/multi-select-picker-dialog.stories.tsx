import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { MultiSelectPickerDialog } from './multi-select-picker-dialog'

const meta = {
  title: 'Components/MultiSelectPickerDialog',
  component: MultiSelectPickerDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof MultiSelectPickerDialog>

export default meta
type Story = StoryObj<typeof meta>

const noteCandidates = [
  { id: 'note-1', label: '決済基盤', sublabel: 'Stripe を用いた本番決済フロー一式', disabled: false },
  { id: 'note-2', label: 'PCI DSS 監査対象', sublabel: null, disabled: true },
  { id: 'note-3', label: '退職者引き継ぎ 2026-08', sublabel: '棚卸し対象の Credential 一式', disabled: false },
]

export const AttachNote: Story = {
  args: {
    open: true,
    title: 'ノートに紐付け',
    searchPlaceholder: 'ノートを検索...',
    disabledLabel: '紐付け済み',
    submitLabel: '紐付ける',
    submittingLabel: '紐付け中...',
    candidates: noteCandidates,
    loading: false,
    onClose: () => {},
    onSubmit: async () => true,
    isSubmitting: false,
  },
}

export const AddNoteMember: Story = {
  args: {
    ...AttachNote.args,
    title: 'Credential を追加',
    searchPlaceholder: '名前・用途で検索...',
    typeFilterLabel: 'キータイプ',
    disabledLabel: '追加済み',
    submitLabel: '追加する',
    submittingLabel: '追加中...',
    candidates: [
      {
        id: 'cred-1',
        label: '本番決済キー',
        sublabel: 'Stripe / API Key ・ 本番決済用',
        disabled: false,
        service: { id: 'svc-stripe', name: 'Stripe' },
        type: { id: 'type-1', name: 'API Key' },
      },
      {
        id: 'cred-2',
        label: '名前未設定',
        sublabel: 'AWS / IAM Access Key',
        disabled: true,
        service: { id: 'svc-aws', name: 'AWS' },
        type: { id: 'type-2', name: 'IAM Access Key' },
      },
    ],
  },
}

export const Loading: Story = {
  args: {
    ...AttachNote.args,
    candidates: [],
    loading: true,
  },
}

export const Empty: Story = {
  args: {
    ...AttachNote.args,
    candidates: [],
  },
}

export const Submitting: Story = {
  args: {
    ...AttachNote.args,
    isSubmitting: true,
  },
}
