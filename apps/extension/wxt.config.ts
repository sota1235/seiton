import { defineConfig } from 'wxt'
import { LOCAL_HTTP_HOSTNAMES } from './src/lib/origin'

// ビルド時に事前付与しておく seiton の Origin（省略可）。
// 通常は optional_host_permissions により options ページで接続先を保存した時点で
// 実行時に権限を要求するため、ビルドし直しは不要。ローカル開発の利便性のため
// デフォルトで localhost:3000 だけは静的に付与しておく。
// 例: WXT_SEITON_ORIGINS="https://<staging>/*,https://<prod>/*"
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
    // cookies は接続診断（Cookie の名前・属性のみ。値は読まない）に使う
    permissions: ['scripting', 'activeTab', 'storage', 'cookies'],
    host_permissions: seitonOrigins,
    // 接続先（staging / prod / ローカル）を実行時に切り替えるための任意権限。
    // インストール時の警告には出ず、options ページで URL を保存したときに
    // その Origin に限って許可ダイアログが出る（lib/permissions.ts）。
    // 平文 http を許すホストは lib/origin.ts の入力検証と同じ一覧から生成し、
    // 検証を通った URL が request 時に manifest 外で拒否されないようにする
    optional_host_permissions: [
      'https://*/*',
      ...LOCAL_HTTP_HOSTNAMES.map((hostname) => `http://${hostname}/*`),
    ],
    // 拡張 ID を dev / リリースビルドで固定するための公開鍵。
    // 未設定の場合は unpacked 読み込みのディレクトリごとに ID が変わるため、
    // staging の EXTENSION_ALLOWED_ORIGINS と合わせる際は設定すること。
    // 生成方法: https://developer.chrome.com/docs/extensions/reference/manifest/key
    ...(process.env['WXT_EXTENSION_KEY'] ? { key: process.env['WXT_EXTENSION_KEY'] } : {}),
  },
})
