import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { useState } from 'react'
import { Tabs, TabNav, tabClass } from './tabs'

const meta = {
  title: 'UI/Tabs',
  component: Tabs,
  subcomponents: { TabNav },
  tags: ['autodocs'],
  args: { label: '種別', value: 'all', onChange: () => {}, tabs: [] },
} satisfies Meta<typeof Tabs>

export default meta
type Story = StoryObj<typeof meta>

const TABS = [
  { value: 'all', label: 'すべて', count: 12 },
  { value: 'expired', label: '有効期限切れ', count: 2 },
  { value: 'unlinked', label: '未紐付け', count: 10 },
]

export const WithCount: Story = {
  render: function Render() {
    const [value, setValue] = useState('all')
    return <Tabs label="種別" value={value} onChange={setValue} tabs={TABS} />
  },
}

/** タブごとにページが分かれるとき */
export const Links: Story = {
  render: () => (
    <TabNav aria-label="インテグレーションの詳細">
      <a href="#overview" aria-current="page" className={tabClass(true)}>
        概要
      </a>
      <a href="#logs" className={tabClass(false)}>
        スキャン履歴
      </a>
    </TabNav>
  ),
}
