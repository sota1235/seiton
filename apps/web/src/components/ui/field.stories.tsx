import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Field, Input, SearchInput, Select, Textarea, TextField } from './field'

const meta = {
  title: 'UI/Field',
  component: Field,
  subcomponents: { Input, SearchInput, Select, Textarea, TextField },
  tags: ['autodocs'],
  args: { htmlFor: 'name', label: 'チーム名', children: <Input id="name" placeholder="例: Platform" /> },
} satisfies Meta<typeof Field>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Required: Story = { args: { required: true } }

export const WithHint: Story = {
  args: {
    htmlFor: 'days',
    label: 'ローテーション間隔（日）',
    hint: '空欄にすると期限を設けません。',
    children: <Input id="days" type="number" aria-describedby="days-hint" />,
  },
}

export const WithError: Story = {
  args: { error: '100 文字以内で入力してください。', children: <Input id="name" aria-invalid aria-describedby="name-error" /> },
}

export const SelectField: Story = {
  args: {
    htmlFor: 'level',
    label: '機密レベル',
    children: (
      <Select id="level">
        <option>High</option>
        <option>Medium</option>
      </Select>
    ),
  },
}

/** 絞り込みに使う幅。長い選択肢は記号に重ならず、途中で省略される */
export const SelectWidths: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="ステータス" className="w-auto">
        <option>稼働中のみ</option>
      </Select>
      <Select aria-label="タイプ" className="w-auto" disabled>
        <option>すべてのタイプ</option>
      </Select>
      <Select aria-label="サービス" className="w-40">
        <option>とても長い名前のカスタムサービス</option>
      </Select>
    </div>
  ),
}

export const TextareaField: Story = {
  args: { htmlFor: 'memo', label: '説明', children: <Textarea id="memo" rows={3} /> },
}

/** 一覧の上に置く検索欄 */
export const Search: Story = {
  render: () => <SearchInput placeholder="名前で検索..." className="w-64" />,
}

/** ラベル・補足・入力欄をまとめて書けるもの */
export const WithTextField: Story = {
  render: () => <TextField label="表示名" hint="画面上の表示だけが変わります。" defaultValue="GitHub" required />,
}
