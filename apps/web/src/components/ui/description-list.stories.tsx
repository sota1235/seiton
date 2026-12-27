import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DescriptionItem, DescriptionList } from './description-list'
import { Section } from './section'

const meta = {
  title: 'UI/DescriptionList',
  component: DescriptionList,
  subcomponents: { DescriptionItem },
  tags: ['autodocs'],
} satisfies Meta<typeof DescriptionList>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <Section title="Credential 情報">
      <DescriptionList>
        <DescriptionItem term="サービス">GitHub</DescriptionItem>
        <DescriptionItem term="キータイプ">Deploy Key</DescriptionItem>
        <DescriptionItem term="オーナーチーム">{null}</DescriptionItem>
        <DescriptionItem term="廃止方法" wide>
          リポジトリの設定の Deploy keys から削除します。
        </DescriptionItem>
      </DescriptionList>
    </Section>
  ),
}
