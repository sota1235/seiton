import { defineConfig } from 'wxt'
import { DEFAULT_EXTENSION_KEY } from './src/lib/extension-id'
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

// 拡張 ID を固定する公開鍵。空文字を指定すると manifest に key を入れない
const extensionKey = process.env['WXT_EXTENSION_KEY'] ?? DEFAULT_EXTENSION_KEY

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'seiton sync',
    description: 'SaaS 管理画面から seiton へ credential を半自動同期する',
    // declarativeContent は対象ページでアイコンを変えるのに使う（ページの URL や内容は読めない）
    permissions: ['scripting', 'activeTab', 'storage', 'declarativeContent'],
    // cookies は接続診断（Cookie の名前・属性のみ。値は読まない）の間だけ持つ。
    // 常に持つと、同期の案内のために許可した SaaS のセッション Cookie まで読めてしまう
    optional_permissions: ['cookies'],
    host_permissions: seitonOrigins,
    // 接続先（staging / prod / ローカル）を実行時に切り替えるための任意権限。
    // インストール時の警告には出ず、options ページで URL を保存したときに
    // その Origin に限って許可ダイアログが出る（lib/permissions.ts）。
    // 同期の案内をオンにしたときに、対象の SaaS の権限を得るのにも使う。
    // 平文 http を許すホストは lib/origin.ts の入力検証と同じ一覧から生成し、
    // 検証を通った URL が request 時に manifest 外で拒否されないようにする
    optional_host_permissions: [
      'https://*/*',
      ...LOCAL_HTTP_HOSTNAMES.map((hostname) => `http://${hostname}/*`),
    ],
    // key がないと、unpacked で読み込むディレクトリごとに拡張 ID が変わり、
    // seiton が既定で許可する拡張 ID と一致しなくなる
    ...(extensionKey ? { key: extensionKey } : {}),
  },
})
