import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Badge } from './badge'
import { RowLink, Table, TableBody, TableHead, TableRow, Td, Th } from './table'

const meta = {
  title: 'UI/Table',
  component: Table,
  subcomponents: { TableHead, TableBody, TableRow, RowLink, Th, Td },
  tags: ['autodocs'],
} satisfies Meta<typeof Table>

export default meta
type Story = StoryObj<typeof meta>

/** 行のどこを押しても詳細を開く */
export const Default: Story = {
  render: () => (
    <Table>
      <TableHead>
        <Th>名前</Th>
        <Th>サービス</Th>
        <Th>設置場所</Th>
      </TableHead>
      <TableBody>
        <TableRow>
          <Td>
            <RowLink href="/inventory/credentials/1">本番デプロイ用</RowLink>
          </Td>
          <Td>GitHub</Td>
          <Td>3 箇所</Td>
        </TableRow>
        <TableRow>
          <Td>
            <RowLink href="/inventory/credentials/2">決済の検証用</RowLink>
          </Td>
          <Td>Stripe</Td>
          <Td>
            <Badge tone="warning">未紐付け</Badge>
          </Td>
        </TableRow>
      </TableBody>
    </Table>
  ),
}
