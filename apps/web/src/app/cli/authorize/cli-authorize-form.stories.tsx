import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CliAuthorizeForm } from './cli-authorize-form'

const meta = {
  title: 'Cli/Authorize/CliAuthorizeForm',
  component: CliAuthorizeForm,
  tags: ['autodocs'],
} satisfies Meta<typeof CliAuthorizeForm>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    email: 'alice@example.com',
    organizationName: 'Example Inc.',
    port: 51234,
    state: 's'.repeat(22),
    codeChallenge: 'c'.repeat(43),
    iapServiceAccount: null,
  },
}
