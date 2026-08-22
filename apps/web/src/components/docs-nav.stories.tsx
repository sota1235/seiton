import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DocsNav } from './docs-nav'

const sections = [
  {
    title: 'インテグレーション',
    items: [
      {
        href: '/docs/integrations/github',
        label: 'GitHub インテグレーションのセットアップ',
      },
      {
        href: '/docs/integrations/google-cloud',
        label: 'Google Cloud インテグレーションのセットアップ',
      },
    ],
  },
  {
    title: '設定',
    items: [
      {
        href: '/docs/settings/services',
        label: 'サービス設定の考え方',
      },
    ],
  },
]

const meta = {
  title: 'Docs/DocsNav',
  component: DocsNav,
  tags: ['autodocs'],
  parameters: {
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname: '/docs/integrations/github',
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="w-64 bg-gray-50 p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DocsNav>

export default meta
type Story = StoryObj<typeof meta>

/** 現在表示中のページ（pathname と一致するリンク）がハイライトされる */
export const Default: Story = {
  args: { sections },
}

/** どのドキュメントも開いていない場合はハイライトなし（parameters は meta と deep merge される） */
export const NoActiveDoc: Story = {
  args: { sections },
  parameters: {
    nextjs: {
      navigation: {
        pathname: '/docs',
      },
    },
  },
}
