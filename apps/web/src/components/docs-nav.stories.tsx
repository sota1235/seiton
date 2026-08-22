import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DocsNav } from './docs-nav'

const sections = [
  {
    title: 'インテグレーション',
    docs: [
      {
        slug: 'integrations/github',
        title: 'GitHub インテグレーションのセットアップ',
        description: 'GitHub App の作成手順',
        order: 1,
      },
      {
        slug: 'integrations/google-cloud',
        title: 'Google Cloud インテグレーションのセットアップ',
        description: 'サービスアカウントの作成手順',
        order: 2,
      },
    ],
  },
  {
    title: '設定',
    docs: [
      {
        slug: 'settings/services',
        title: 'サービス設定の考え方',
        description: 'サービス・キー種別の概念',
        order: 1,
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

/** 一覧ページなど、どのドキュメントも開いていない場合はハイライトなし */
export const NoActiveDoc: Story = {
  args: { sections },
  parameters: {
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname: '/docs',
      },
    },
  },
}
