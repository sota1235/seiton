import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RequestInputDialog } from './request-input-dialog'

const people = [
  { id: 'user-1', name: '佐藤 花子', email: 'sato@example.com' },
  { id: 'user-2', name: '鈴木 太郎', email: 'suzuki@example.com' },
]

/** 画面を開いたときに呼ぶ API の応答を差し替える */
function mockFetch(respond: (url: string) => Response) {
  return () => {
    const original = window.fetch
    window.fetch = async (input) => respond(String(input))
    return () => {
      window.fetch = original
    }
  }
}

const meta = {
  title: 'Dashboard/Inbox/RequestInputDialog',
  component: RequestInputDialog,
  tags: ['autodocs'],
  args: {
    target: { locationId: 'loc-1', title: 'STRIPE_KEY' },
    onClose: () => {},
    onRequested: () => {},
  },
} satisfies Meta<typeof RequestInputDialog>

export default meta
type Story = StoryObj<typeof meta>

/** Location の管理者がはじめから選ばれている */
export const WithAdmin: Story = {
  beforeEach: mockFetch((url) =>
    Response.json(url.startsWith('/api/users') ? { items: people } : { admins: [{ userId: 'user-2' }] }),
  ),
}

export const LoadFailed: Story = { beforeEach: mockFetch(() => new Response(null, { status: 500 })) }
