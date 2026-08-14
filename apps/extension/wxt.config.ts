import { defineConfig } from 'wxt'

// seiton の接続先 Origin（Cookie 認証のための host_permissions）。
// ビルド時に環境変数で差し替える: WXT_SEITON_ORIGINS="https://<staging>/*,https://<prod>/*"
// SaaS 側ドメインの host_permissions は不要（activeTab + ユーザー起点の scripting 注入で足りる）
const seitonOrigins = (process.env['WXT_SEITON_ORIGINS'] ?? 'http://localhost:3000/*')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0)

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'seiton sync',
    description: 'SaaS 管理画面から seiton へ credential を半自動同期する',
    permissions: ['scripting', 'activeTab', 'storage'],
    host_permissions: seitonOrigins,
    // 拡張 ID を dev / リリースビルドで固定するための公開鍵。
    // 未設定の場合は unpacked 読み込みのディレクトリごとに ID が変わるため、
    // staging の EXTENSION_ALLOWED_ORIGINS と合わせる際は設定すること。
    // 生成方法: https://developer.chrome.com/docs/extensions/reference/manifest/key
    ...(process.env['WXT_EXTENSION_KEY'] ? { key: process.env['WXT_EXTENSION_KEY'] } : {}),
  },
})
