import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ApiTokenList, type ApiTokenItem } from './api-token-list'

const day = 86_400_000
const fromNow = (days: number) => new Date(Date.now() + days * day).toISOString()

const base: ApiTokenItem = {
  id: 'tok-1',
  kind: 'personal',
  name: 'claude-code on macbook',
  identifierHint: 'x7Kq',
  scope: 'write',
  expiresAt: fromNow(60),
  lastUsedAt: fromNow(-1),
  revokedAt: null,
  revokedReason: null,
  maxExpiresAt: null,
  user: { id: 'user-1', name: 'Alice' },
}

const meta = {
  title: 'Dashboard/Settings/ApiTokenList',
  component: ApiTokenList,
  tags: ['autodocs'],
  args: { showOwner: false, onRevoke: () => {} },
} satisfies Meta<typeof ApiTokenList>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    tokens: [
      base,
      { ...base, id: 'tok-2', name: 'ci', scope: 'read', lastUsedAt: null },
      { ...base, id: 'tok-3', name: 'old laptop', expiresAt: fromNow(-3) },
      { ...base, id: 'tok-4', name: 'lost laptop', revokedAt: fromNow(-10) },
    ],
  },
}

/** CLI のブラウザログイン。1 件につき 1 行で、更新しても増えない */
export const CliLogin: Story = {
  args: {
    tokens: [
      { ...base, kind: 'cli', name: 'seiton CLI', expiresAt: fromNow(30), maxExpiresAt: fromNow(80) },
      {
        ...base,
        id: 'tok-2',
        kind: 'cli',
        name: 'old laptop',
        maxExpiresAt: fromNow(80),
        revokedAt: fromNow(-1),
        revokedReason: 'refresh_token_reuse',
      },
    ],
  },
}

/** admin が組織内の全トークンを表示している場合 */
export const WithOwner: Story = {
  args: {
    showOwner: true,
    tokens: [base, { ...base, id: 'tok-2', name: 'ci', user: { id: 'user-2', name: 'Bob' } }],
  },
}

export const Empty: Story = { args: { tokens: [] } }
