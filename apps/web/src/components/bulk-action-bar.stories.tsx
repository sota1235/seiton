import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import type { BulkAction } from '@/lib/bulk-action'
import { BulkActionBar } from './bulk-action-bar'

type Item = { key: string; hasIssue: boolean }

const action = (id: string, label: (count: number) => string, appliesTo: (item: Item) => boolean): BulkAction<Item> => ({
  id,
  label,
  runningLabel: '処理中...',
  failedMessage: (count) => `${count} 件を処理できませんでした`,
  intervalMs: 0,
  rowKeyOf: (item) => (appliesTo(item) ? item.key : null),
  run: async () => ({ status: 'done' }),
})
const createIssue = action('create-issue', (count) => `${count} 件の Issue を作成`, (item) => !item.hasIssue)
const archive = action('archive', (count) => `${count} 件をアーカイブ`, () => true)

const items: Item[] = [1, 2, 3, 4, 5].map((n) => ({ key: String(n), hasIssue: n > 3 }))

const meta = {
  title: 'Components/BulkActionBar',
  component: BulkActionBar<Item>,
  tags: ['autodocs'],
  args: {
    targets: items,
    selected: [],
    actions: [createIssue],
    progress: null,
    isStopping: false,
    isBusy: false,
    summaryError: null,
    onToggleAll: () => {},
    onRun: () => {},
    onStop: () => {},
  },
} satisfies Meta<typeof BulkActionBar<Item>>

export default meta
type Story = StoryObj<typeof meta>

export const NotSelected: Story = {}

export const PartlyApplicable: Story = { args: { selected: items } }

export const NothingApplicable: Story = { args: { selected: items.slice(3) } }

export const MultipleActions: Story = { args: { selected: items, actions: [createIssue, archive] } }

export const Running: Story = {
  args: { selected: items.slice(1), progress: { label: 'Issue を作成中...', finished: 1, total: 3 } },
}

export const Failed: Story = {
  args: {
    selected: items.slice(0, 1),
    summaryError: '1 件の Issue を作成できませんでした。理由は一覧の行に表示しています',
  },
}
