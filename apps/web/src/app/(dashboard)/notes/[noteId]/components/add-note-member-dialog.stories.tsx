import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AddNoteMemberDialog } from './add-note-member-dialog'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/AddNoteMemberDialog',
  component: AddNoteMemberDialog,
  tags: ['autodocs'],
} satisfies Meta<typeof AddNoteMemberDialog>

export default meta
type Story = StoryObj<typeof meta>

const credentialCandidates = [
  { id: 'cred-1', label: 'Stripe / API Key', sublabel: '本番決済処理', alreadyMember: true },
  { id: 'cred-2', label: 'Stripe / Webhook Secret', sublabel: null, alreadyMember: false },
  { id: 'cred-3', label: 'AWS / IAM Access Key', sublabel: 'デプロイ用', alreadyMember: false },
  { id: 'cred-4', label: 'GitHub / PAT (classic)', sublabel: 'CI からの API 呼び出し', alreadyMember: false },
]

export const Credentials: Story = {
  args: {
    open: true,
    kind: 'credential',
    candidates: credentialCandidates,
    loading: false,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
  },
}

export const Loading: Story = {
  args: {
    open: true,
    kind: 'location',
    candidates: [],
    loading: true,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
  },
}

export const NoCandidates: Story = {
  args: {
    open: true,
    kind: 'location',
    candidates: [],
    loading: false,
    onClose: () => {},
    onSubmit: async () => {},
    isSubmitting: false,
  },
}
