import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ExtensionDownloadSection } from './extension-download-section'

const meta = {
  title: 'Dashboard/Integrations/ExtensionDownloadSection',
  component: ExtensionDownloadSection,
  tags: ['autodocs'],
  args: { version: '0.0.7' },
} satisfies Meta<typeof ExtensionDownloadSection>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** 拡張を同梱していない環境 */
export const NotBundled: Story = { args: { version: null } }
