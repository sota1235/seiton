import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

type Props = {
  searchParams: Promise<{ app_id?: string; app_name?: string; app_slug?: string }>
}

/**
 * GitHub App マニフェストフロー 完了ページ
 *
 * コールバックルートから app_id / app_name / app_slug を URL パラメータで受け取り、
 * github_app_credentials クッキー（5 分有効）から pem / webhook_secret を読み取って表示する。
 * ユーザーはここで表示された値を環境変数に設定する。
 */
export default async function SetupCompletePage({ searchParams }: Props) {
  const { app_id, app_name, app_slug } = await searchParams

  if (!app_id || !app_name || !app_slug) {
    redirect('/integrations')
  }

  const cookieStore = await cookies()
  const credentialsCookie = cookieStore.get('github_app_credentials')?.value

  let pem: string | null = null
  let webhookSecret: string | null = null

  if (credentialsCookie) {
    try {
      const parsed = JSON.parse(credentialsCookie) as { pem?: string; webhook_secret?: string }
      pem = parsed.pem ?? null
      webhookSecret = parsed.webhook_secret ?? null
    } catch {
      // クッキーが破損している場合は無視
    }
  }

  return (
    <div className="p-8 max-w-2xl">
      <h1 className="text-lg font-semibold mb-2">GitHub App の作成が完了しました</h1>
      <p className="text-sm text-muted-foreground mb-6">
        以下の値を環境変数に設定してください。
        <span className="text-destructive font-medium">
          この画面は 5 分後に消えます。今すぐコピーしてください。
        </span>
      </p>

      <div className="space-y-4">
        <EnvVarBlock label="GITHUB_APP_ID" value={app_id} />
        <EnvVarBlock label="NEXT_PUBLIC_GITHUB_APP_NAME" value={app_slug} />

        {pem ? (
          <EnvVarBlock
            label="GITHUB_APP_PRIVATE_KEY"
            value={pem}
            monospace
            description="改行を含む PEM 形式の秘密鍵です。環境変数に設定する際は改行を \n に置換するか、ファイルとして渡してください。"
          />
        ) : (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            秘密鍵（GITHUB_APP_PRIVATE_KEY）を取得できませんでした。
            クッキーの有効期限（5 分）が切れている可能性があります。
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/integrations/github/setup" className="underline ml-1">
              最初からやり直す
            </a>
          </div>
        )}

        {webhookSecret && (
          <EnvVarBlock
            label="GITHUB_WEBHOOK_SECRET"
            value={webhookSecret}
            description="Webhook を使用する場合に設定します。現在のセットアップでは Webhook は無効のため、後で設定しても問題ありません。"
          />
        )}

        <EnvVarBlock
          label="NEXT_PUBLIC_GITHUB_APP_NAME（アプリ名）"
          value={app_name}
          description="表示用のアプリ名です。slug（上記）と異なる場合があります。"
        />
      </div>

      <div className="mt-8 p-4 bg-gray-50 rounded-md text-xs text-muted-foreground">
        <p className="font-medium mb-1">次のステップ</p>
        <ol className="list-decimal list-inside space-y-1">
          <li>上記の環境変数を .env.local または本番環境の環境変数に設定する</li>
          <li>サーバーを再起動する</li>
          <li>
            GitHub App の設定ページ（
            <a
              href={`https://github.com/settings/apps/${app_slug}`}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              github.com/settings/apps/{app_slug}
            </a>
            ）でインストールを行う
          </li>
        </ol>
      </div>

      <div className="mt-6">
        <a
          href="/integrations"
          className="text-sm text-muted-foreground underline"
        >
          インテグレーション一覧に戻る
        </a>
      </div>
    </div>
  )
}

function EnvVarBlock({
  label,
  value,
  monospace = false,
  description,
}: {
  label: string
  value: string
  monospace?: boolean
  description?: string
}) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-1">{label}</p>
      <pre
        className={`text-xs p-3 bg-gray-900 text-gray-100 rounded-md overflow-auto whitespace-pre-wrap break-all ${monospace ? 'font-mono' : ''}`}
      >
        {value}
      </pre>
      {description && (
        <p className="text-xs text-muted-foreground mt-1">{description}</p>
      )}
    </div>
  )
}
