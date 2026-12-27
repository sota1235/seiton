import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import type { StorybookConfig } from '@storybook/nextjs-vite'

const config: StorybookConfig = {
  framework: '@storybook/nextjs-vite',
  // `tags: ['autodocs']` の説明ページを生成する
  addons: ['@storybook/addon-docs'],
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  viteFinal: async (viteConfig) =>
    mergeConfig(viteConfig, {
      resolve: {
        alias: {
          // node:crypto に間接依存するクライアントコンポーネントをブラウザで描画するためのスタブ
          //（詳細は node-crypto-stub.ts のコメントを参照）
          'node:crypto': fileURLToPath(new URL('./node-crypto-stub.ts', import.meta.url)),
        },
      },
    }),
}

export default config
