import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InlineCodeText } from './inline-code-text'

const meta = {
  title: 'Components/InlineCodeText',
  component: InlineCodeText,
  tags: ['autodocs'],
} satisfies Meta<typeof InlineCodeText>

export default meta
type Story = StoryObj<typeof meta>

export const WithCommand: Story = {
  args: {
    text: '対象アカウントの「キー」タブから該当キーを削除する（gcloud なら `gcloud iam service-accounts keys delete`）。',
  },
}

export const PlainText: Story = {
  args: {
    text: 'バッククオートを含まない平文はそのまま表示される。',
  },
}

export const UnbalancedBacktick: Story = {
  args: {
    text: '対になっていない `バッククオートは解釈せずそのまま出す。',
  },
}
