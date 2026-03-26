import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PermissionsSection } from './permissions-section'

const meta = {
  title: 'Dashboard/Inventory/PermissionsSection',
  component: PermissionsSection,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PermissionsSection>

export default meta
type Story = StoryObj<typeof meta>

export const ScannerSimple: Story = {
  args: {
    permissions: { source: 'scanner', summary: 'read-write' },
  },
}

export const ScannerWithDetails: Story = {
  args: {
    permissions: {
      source: 'scanner',
      summary: 'api-key',
      details: {
        browserKeyRestrictions: {
          allowedReferrers: ['https://example.com/*'],
        },
        apiRestrictions: {
          allowedApis: ['maps-backend.googleapis.com'],
        },
      },
    },
  },
}

export const Manual: Story = {
  args: {
    permissions: {
      source: 'manual',
      freeText: 'リポジトリの読み取り権限のみ。\nデプロイには使用しないこと。',
    },
  },
}

export const NoPermissions: Story = {
  args: {
    permissions: null,
  },
}
