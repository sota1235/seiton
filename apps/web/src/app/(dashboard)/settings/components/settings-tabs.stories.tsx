import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SettingsTabs } from './settings-tabs'

const meta = {
  title: 'Dashboard/Settings/SettingsTabs',
  component: SettingsTabs,
  tags: ['autodocs'],
} satisfies Meta<typeof SettingsTabs>

export default meta
type Story = StoryObj<typeof meta>

export const Services: Story = {
  parameters: { nextjs: { navigation: { segments: [['services', 'services']] } } },
}

export const ApiTokens: Story = {
  parameters: { nextjs: { navigation: { segments: [['api-tokens', 'api-tokens']] } } },
}

export const Organization: Story = {
  parameters: { nextjs: { navigation: { segments: [['organization', 'organization']] } } },
}
