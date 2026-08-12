import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NoteMemberSection } from './note-member-section'

const meta = {
  title: 'Dashboard/Notes/NoteDetail/NoteMemberSection',
  component: NoteMemberSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-4xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteMemberSection>

export default meta
type Story = StoryObj<typeof meta>

export const Credentials: Story = {
  args: {
    kind: 'credential',
    items: [
      {
        id: 'cred-1',
        label: 'Stripe / API Key',
        sublabel: '••••1234',
        href: '/inventory/credentials/cred-1',
      },
      {
        id: 'cred-2',
        label: 'Stripe / Webhook Secret',
        sublabel: null,
        href: '/inventory/credentials/cred-2',
      },
      {
        id: 'cred-3',
        label: 'AWS / IAM Access Key',
        sublabel: '••••WXYZ',
        href: '/inventory/credentials/cred-3',
      },
    ],
    onAdd: () => {},
    onRemove: () => {},
    isRemoving: false,
  },
}

export const Locations: Story = {
  args: {
    kind: 'location',
    items: [
      {
        id: 'loc-1',
        label: 'STRIPE_KEY',
        sublabel: 'github / org/repo-A/STRIPE_KEY',
        href: '/inventory/loc-1',
      },
      {
        id: 'loc-2',
        label: 'STRIPE_KEY',
        sublabel: 'github / org/repo-B/STRIPE_KEY',
        href: '/inventory/loc-2',
        deleted: true,
      },
    ],
    onAdd: () => {},
    onRemove: () => {},
    isRemoving: false,
  },
}

export const Empty: Story = {
  args: {
    kind: 'credential',
    items: [],
    onAdd: () => {},
    onRemove: () => {},
    isRemoving: false,
  },
}
