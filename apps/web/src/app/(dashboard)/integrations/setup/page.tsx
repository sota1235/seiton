import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'

/**
 * GitHub App マニフェストフロー セットアップページ
 *
 * /api/integrations/github/setup から state クッキーをセットされた後にリダイレクトされる。
 * GitHub の apps/new エンドポイントへ POST するフォームを表示する。
 */
export default async function SetupGitHubAppPage() {
  const cookieStore = await cookies()
  const state = cookieStore.get('github_setup_state')?.value

  // state がない場合は起点 API 経由でアクセスされていないので弾く
  if (!state) {
    redirect('/integrations')
  }

  // リクエストホストからベース URL を構築（env var に依存しない）
  const headersList = await headers()
  const host = headersList.get('host') ?? 'localhost:3000'
  const proto = host.startsWith('localhost') ? 'http' : 'https'
  const baseUrl = `${proto}://${host}`

  const manifest = JSON.stringify({
    name: 'Seiton',
    url: baseUrl,
    hook_attributes: {
      // スキャンはポーリングのため webhook は非アクティブで可
      url: `${baseUrl}/api/webhooks/github`,
      active: false,
    },
    redirect_url: `${baseUrl}/api/integrations/github/setup/callback`,
    default_permissions: {
      // リポジトリ・環境シークレット読み取り
      secrets: 'read',
      // 組織シークレット読み取り
      organization_secrets: 'read',
      // 全アプリ必須
      metadata: 'read',
    },
    default_events: [],
  })

  return (
    <div className="p-8 max-w-xl">
      <h1 className="text-lg font-semibold mb-2">GitHub App のセットアップ</h1>
      <p className="text-sm text-muted-foreground mb-6">
        以下のボタンをクリックすると GitHub に移動し、Seiton 用の GitHub App を自動作成します。
        作成後、<code className="text-xs bg-gray-100 px-1 rounded">GITHUB_APP_ID</code> と{' '}
        <code className="text-xs bg-gray-100 px-1 rounded">GITHUB_APP_PRIVATE_KEY</code>{' '}
        が発行されるので環境変数に設定してください。
      </p>

      <form method="POST" action="https://github.com/settings/apps/new">
        <input type="hidden" name="manifest" value={manifest} />
        <input type="hidden" name="state" value={state} />
        <button
          type="submit"
          className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-md hover:bg-gray-700 transition-colors"
        >
          <GitHubIcon />
          GitHub で App を作成する
        </button>
      </form>

      <details className="mt-6 text-xs text-muted-foreground">
        <summary className="cursor-pointer">送信するマニフェスト内容を確認する</summary>
        <pre className="mt-2 p-3 bg-gray-50 rounded overflow-auto">{JSON.stringify(JSON.parse(manifest), null, 2)}</pre>
      </details>
    </div>
  )
}

function GitHubIcon() {
  return (
    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
        clipRule="evenodd"
      />
    </svg>
  )
}
