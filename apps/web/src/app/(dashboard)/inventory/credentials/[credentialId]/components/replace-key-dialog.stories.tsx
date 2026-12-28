import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ReplaceKeyDialog } from './replace-key-dialog'

const candidates = [
  { id: 'cred-2', name: '本番デプロイ用 GitHub PAT（2026 年）', identifierHint: 'ef12' },
  { id: 'cred-3', name: null, identifierHint: '9a0b' },
]

const preview = {
  locationCount: 3,
  adminNames: ['山田 太郎', '佐藤 花子'],
  ownerTeamName: { before: null, after: 'Platform' },
  purpose: { before: '検証用', after: 'CI/CD デプロイ用' },
  sensitivityLevel: { before: 'medium', after: 'high' },
  rotationPeriodDays: { before: null, after: 90 },
  noteTitles: ['決済基盤'],
  skippedNoteCount: 1,
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

function mockApi(items: unknown[]) {
  return () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/replacement')) return json({ preview })
      if (url.includes('/api/inventory/credentials')) return json({ items, hasMore: false })
      return originalFetch(input)
    }
    return () => {
      globalThis.fetch = originalFetch
    }
  }
}

const meta = {
  title: 'Dashboard/Inventory/CredentialDetail/ReplaceKeyDialog',
  component: ReplaceKeyDialog,
  tags: ['autodocs'],
  args: {
    open: true,
    onClose: () => {},
    credential: {
      id: 'cred-1',
      name: '本番デプロイ用 GitHub PAT',
      service: { id: 'svc-1', name: 'GitHub' },
      keyType: { id: 'type-1', name: 'Personal Access Token' },
      plannedAction: null,
    },
    canCreate: true,
    onReplaced: () => {},
  },
  beforeEach: mockApi(candidates),
} satisfies Meta<typeof ReplaceKeyDialog>

export default meta
type Story = StoryObj<typeof meta>

/** 候補を押すと、引き継ぐ内容の確認に進む */
export const Default: Story = {}

export const NoCandidates: Story = { beforeEach: mockApi([]) }

export const CannotCreate: Story = { args: { canCreate: false } }
