import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // tsconfig の jsx: 'preserve' は Vite の変換で扱えないため、テスト時のみ自動ランタイムを指定する
  oxc: {
    jsx: { runtime: 'automatic' },
  },
  test: {
    environment: 'node',
    // コンポーネントは react-dom/server で静的描画して検証するため jsdom は不要
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.stories.tsx'],
    },
  },
})
