import { LOCATION_TYPE_KEYS, LOCATION_TYPE_NAMES } from '../location-type-keys'

export type PresetKeyTypeDefinition = {
  name: string
  displayOrder: number
  /** 廃止方法（発行元でのキー失効手順）の公式ドキュメント URL */
  revocationGuideUrl?: string
  /** 廃止方法のテキスト手順。公式ドキュメントがない場合の正、ある場合の要約 */
  revocationGuideText?: string
}

export type PresetDefinition = {
  name: string
  iconUrl?: string
  integrationType?: string
  displayOrder: number
  keyTypes: PresetKeyTypeDefinition[]
  // key はスキャナが書き込む location 種別の機械可読キー（正本は LOCATION_TYPE_KEYS）
  locationTypes: { name: string; key: string; displayOrder: number }[]
}

// Credential / Location 共通のサービスプリセットカタログ。
// name と locationTypes[].key は識別子（conflict target / スキャナ解決キー）であり、
// 変更すると別レコード扱いになるため、rename はマイグレーションで行うこと
export const PRESET_SERVICES: PresetDefinition[] = [
  {
    name: 'GitHub',
    integrationType: 'github',
    displayOrder: 0,
    keyTypes: [
      {
        name: 'PAT (classic)',
        displayOrder: 0,
        revocationGuideUrl:
          'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens',
        revocationGuideText:
          'GitHub の Settings → Developer settings → Personal access tokens → Tokens (classic) から対象のトークンを Delete する。',
      },
      {
        name: 'PAT (fine-grained)',
        displayOrder: 1,
        revocationGuideUrl:
          'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens',
        revocationGuideText:
          'GitHub の Settings → Developer settings → Personal access tokens → Fine-grained tokens から対象のトークンを Delete する。',
      },
      {
        name: 'GitHub App Private Key',
        displayOrder: 2,
        revocationGuideUrl:
          'https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps',
        revocationGuideText:
          'GitHub App の設定ページ（Settings → Developer settings → GitHub Apps → 対象 App）の Private keys から対象の鍵を Delete する。使用中の鍵を消すと App が認証できなくなるため、必要なら先に新しい鍵を生成して切り替える。',
      },
      {
        name: 'Deploy Key',
        displayOrder: 3,
        revocationGuideUrl:
          'https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys',
        revocationGuideText:
          '対象リポジトリの Settings → Deploy keys から該当する鍵を Delete する。',
      },
    ],
    locationTypes: [
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET], key: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, displayOrder: 0 },
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET], key: LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, displayOrder: 1 },
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET], key: LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, displayOrder: 2 },
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.GITHUB_REPO], key: LOCATION_TYPE_KEYS.GITHUB_REPO, displayOrder: 3 },
    ],
  },
  {
    name: 'Google Cloud',
    integrationType: 'gcp',
    displayOrder: 1,
    keyTypes: [
      {
        name: 'Service Account Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://cloud.google.com/iam/docs/keys-create-delete',
        revocationGuideText:
          'Google Cloud コンソールの IAM と管理 → サービスアカウント → 対象アカウントの「キー」タブから該当キーを削除する（gcloud なら `gcloud iam service-accounts keys delete`）。影響が不明な場合は先に無効化して様子を見る。',
      },
      {
        name: 'API Key',
        displayOrder: 1,
        revocationGuideUrl: 'https://cloud.google.com/docs/authentication/api-keys',
        revocationGuideText:
          'Google Cloud コンソールの API とサービス → 認証情報から対象の API キーを削除する。',
      },
    ],
    locationTypes: [
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER], key: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, displayOrder: 0 },
    ],
  },
  {
    name: 'AWS',
    integrationType: 'aws',
    displayOrder: 2,
    keyTypes: [
      {
        name: 'IAM Access Key',
        displayOrder: 0,
        revocationGuideUrl:
          'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html',
        revocationGuideText:
          'AWS コンソールの IAM → ユーザー → 対象ユーザーの「セキュリティ認証情報」タブから該当アクセスキーを無効化し、影響がないことを確認してから削除する（CLI なら `aws iam update-access-key` / `aws iam delete-access-key`）。',
      },
    ],
    locationTypes: [
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER], key: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, displayOrder: 0 },
    ],
  },
  {
    name: 'Slack',
    displayOrder: 3,
    keyTypes: [
      {
        name: 'Bot Token',
        displayOrder: 0,
        revocationGuideUrl: 'https://docs.slack.dev/reference/methods/auth.revoke/',
        revocationGuideText:
          'auth.revoke API でトークンを失効させるか、ワークスペースから対象アプリをアンインストールする（アンインストールでそのアプリのトークンはすべて無効になる）。',
      },
      {
        name: 'User Token',
        displayOrder: 1,
        revocationGuideUrl: 'https://docs.slack.dev/reference/methods/auth.revoke/',
        revocationGuideText:
          'auth.revoke API でトークンを失効させるか、対象ユーザーがアプリの認可を取り消す（Slack のユーザー設定 → アプリ管理）。',
      },
      {
        name: 'Webhook URL',
        displayOrder: 2,
        revocationGuideText:
          'Slack アプリの管理画面（api.slack.com/apps → 対象アプリ → Incoming Webhooks）から該当の Webhook を削除する。レガシーの Incoming Webhook はワークスペースのカスタムインテグレーション設定から削除する。',
      },
      {
        name: 'App-Level Token',
        displayOrder: 3,
        revocationGuideText:
          'Slack アプリの管理画面（api.slack.com/apps → 対象アプリ → Basic Information → App-Level Tokens）から該当トークンを Revoke する。',
      },
      {
        name: 'Signing Secret',
        displayOrder: 4,
        revocationGuideUrl:
          'https://docs.slack.dev/authentication/verifying-requests-from-slack/',
        revocationGuideText:
          'Slack アプリの管理画面（api.slack.com/apps → 対象アプリ → Basic Information）の Signing Secret で Regenerate を押して再生成する。Slack からのリクエストの検証に使う値のため、受信側のサーバーの値も差し替える。',
      },
      {
        name: 'Client Secret',
        displayOrder: 5,
        revocationGuideUrl:
          'https://docs.slack.dev/authentication/verifying-requests-from-slack/',
        revocationGuideText:
          'Slack アプリの管理画面（api.slack.com/apps → 対象アプリ → Basic Information）の Client Secret で Regenerate を押して再生成する。古い値は手動で失効させない限り 24 時間使えるため、その間にアプリの値を差し替える。漏洩した場合は、待たずに古い値を失効させる。',
      },
      {
        name: 'Service Token',
        displayOrder: 6,
        revocationGuideUrl:
          'https://docs.slack.dev/tools/slack-cli/guides/authorizing-the-slack-cli/',
        revocationGuideText:
          'Slack CLI で `slack auth revoke --token <対象のトークン>` を実行する。CI/CD から Slack CLI を使うためのトークンで、期限がなく、発行した人のアカウントに紐づく。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Stripe',
    displayOrder: 4,
    keyTypes: [
      {
        name: 'Secret Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://docs.stripe.com/keys',
        revocationGuideText:
          'Stripe ダッシュボードの API keys で対象のキーのメニューを開き、Expire key で失効する。使い続ける場合は Rotate key で新しいキーに切り替える。古いキーを最大 7 日間並行して使えるが、漏洩した場合は Expiration で Now を選んですぐに無効にする。権限を絞ったキー（rk_ で始まる、以前の Restricted key）も同じ手順。',
      },
      {
        name: 'Publishable Key',
        displayOrder: 1,
        revocationGuideUrl: 'https://docs.stripe.com/keys',
        revocationGuideText:
          'ブラウザやアプリに埋め込む公開前提の値で、使える API の操作も限られるため、公開されても失効は不要。Expire key での失効はできない。',
      },
      {
        name: 'Webhook Secret',
        displayOrder: 2,
        revocationGuideUrl: 'https://docs.stripe.com/webhooks',
        revocationGuideText:
          'Stripe の Workbench の Webhooks タブで対象のエンドポイントを開き、メニューの Roll secret で署名シークレットを更新する。古い値はすぐに無効にするか、最大 7 日間並行して使える。その間に受信側のサーバーの値を差し替える。エンドポイント自体が不要なら削除する。',
      },
      {
        name: 'Organization API Key',
        displayOrder: 3,
        revocationGuideUrl: 'https://docs.stripe.com/keys',
        revocationGuideText:
          'Stripe ダッシュボードの組織の API keys で、対象のキー（sk_org で始まる）を失効する。組織内の複数のアカウントを操作できるキーのため、失効前に利用箇所の確認を徹底する。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Cloudflare',
    integrationType: 'cloudflare',
    displayOrder: 5,
    keyTypes: [
      {
        name: 'API Token',
        displayOrder: 0,
        revocationGuideUrl: 'https://developers.cloudflare.com/fundamentals/api/how-to/roll-token/',
        revocationGuideText:
          'Cloudflare ダッシュボード右上のプロフィール → Settings → User settings → API credentials → API tokens から対象トークンを Delete する（一時停止なら Disable）。使い続ける場合は Roll で値を入れ替えられる。権限は変わらず、古い値は無効になる。',
      },
      {
        name: 'Account API Token',
        displayOrder: 1,
        revocationGuideText:
          'Cloudflare ダッシュボード右上のプロフィール → Settings → Account settings → Access management → Account API tokens から該当トークンを Delete する。アカウントの Super Administrator 以外は、自分が作ったトークンだけを操作できる。',
      },
      {
        name: 'Global API Key',
        displayOrder: 2,
        revocationGuideUrl: 'https://developers.cloudflare.com/fundamentals/api/get-started/keys/',
        revocationGuideText:
          'Global API Key は個別に失効できないため、Cloudflare ダッシュボード右上のプロフィール → Settings → User settings → API credentials → API keys の Global API Key を Change でロールする（旧キーは即時無効になる）。旧方式のキーのため、権限を絞った API Token への移行を検討する。',
      },
      {
        name: 'Origin CA Key',
        displayOrder: 3,
        revocationGuideUrl:
          'https://developers.cloudflare.com/fundamentals/api/reference/deprecations/',
        revocationGuideText:
          'Cloudflare は 2026 年 9 月 30 日にこのキー（Service Key）を廃止すると案内している。X-Auth-User-Service-Key ヘッダーで使っている箇所を、必要な権限だけを付けた API Token に切り替える。cloudflared は 2022 年 11 月以降の版、origin-ca-issuer は API Token に対応した版に更新する。画面にキーが残っている場合は、Origin CA Key の Change を押すと、それまでに表示した値がすべて即時無効になる。',
      },
      {
        name: 'Access Service Token',
        displayOrder: 4,
        revocationGuideUrl:
          'https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/',
        revocationGuideText:
          'Cloudflare ダッシュボードの Zero Trust → Access controls → Service credentials → Service Tokens で、対象のトークンを Disable token で止め、影響がないことを確認してから削除する。Disable は Enable token で戻せる。使い続ける場合は Rotate secret で Client Secret を入れ替える。古い値を 1 時間から 30 日まで並行して使えるが、漏洩した場合は Revoke immediately を選ぶ。',
      },
      {
        name: 'Tunnel Token',
        displayOrder: 5,
        revocationGuideUrl: 'https://developers.cloudflare.com/tunnel/reference/tunnel-tokens/',
        revocationGuideText:
          'Cloudflare ダッシュボードの Networking → Tunnels → 対象のトンネル → Overview の Tunnel token で Rotate token を選ぶ。接続済みの cloudflared は再起動か切断まで動き続けるため、漏洩した場合は Also disconnect existing replicas も選ぶ（新しいトークンで cloudflared を入れ直すまで通信が止まる）。',
      },
      {
        name: 'Turnstile Secret Key',
        displayOrder: 6,
        revocationGuideUrl:
          'https://developers.cloudflare.com/turnstile/troubleshooting/rotate-secret-key/',
        revocationGuideText:
          'Cloudflare ダッシュボードの Turnstile で対象のウィジェットを開き、Settings → Rotate Secret Key を選ぶ。2 時間は新旧両方のキーが使えるため、その間にサーバーの値を差し替える。漏洩した場合は、画面ではなく API（Rotate Secret）を `invalidate_immediately: true` で呼び出し、古いキーをすぐに無効にする。',
      },
    ],
    locationTypes: [
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET], key: LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET, displayOrder: 0 },
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.CLOUDFLARE_SECRETS_STORE], key: LOCATION_TYPE_KEYS.CLOUDFLARE_SECRETS_STORE, displayOrder: 1 },
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.CLOUDFLARE_PAGES_SECRET], key: LOCATION_TYPE_KEYS.CLOUDFLARE_PAGES_SECRET, displayOrder: 2 },
    ],
  },
  {
    name: 'Claude',
    integrationType: 'anthropic',
    displayOrder: 6,
    keyTypes: [
      {
        name: 'API Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://platform.claude.com/docs/en/manage-claude/api-keys',
        revocationGuideText:
          'Claude Console の API keys（platform.claude.com/keys/api-keys）で対象のキーを Disable し、影響がないことを確認してから Delete する。Disable したキーは Re-enable で戻せるが（組織でキーの新規作成を止めている間は戻せない）、Delete は元に戻せない。どの個人・サービスアカウントにも紐づかない Workspace key は旧形式のため、使い続ける場合は Personal key か Service account key に切り替える。',
      },
      {
        name: 'Admin API Key',
        displayOrder: 1,
        revocationGuideUrl: 'https://platform.claude.com/docs/en/manage-claude/admin-api-keys',
        revocationGuideText:
          'Claude Console の Admin keys（platform.claude.com/keys/admin-keys）から対象のキーを Delete する。猶予期間はなく、次のリクエストから使えなくなる。使い続ける場合は、先に新しいキーを作って切り替える。組織全体を操作できる強いキーのため、失効前に利用箇所の確認を徹底する。',
      },
      {
        name: 'Enterprise Admin API Key',
        displayOrder: 2,
        revocationGuideUrl: 'https://platform.claude.com/docs/en/manage-claude/admin-api-keys',
        revocationGuideText:
          'claude.ai の Organization settings → API の Keys から対象のキーを Delete する。猶予期間はなく、次のリクエストから使えなくなる。使い続ける場合は、先に同じスコープの新しいキーを作って切り替える。自動では期限切れにならない。Compliance Access Key や Analytics API key と呼ばれるキーもこの種類。組織をまたぐキーを admin.claude.com で作った場合は、admin.claude.com の API keys から削除する。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'OpenAI',
    integrationType: 'openai',
    displayOrder: 7,
    keyTypes: [
      {
        name: 'Project API Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://developers.openai.com/api/docs/guides/api-keys',
        revocationGuideText:
          'OpenAI Platform の API keys（platform.openai.com/api-keys）で対象プロジェクトを選び、対象キーを Revoke する。通常は数秒で使えなくなるが、反映まで最大 15 分かかることがある。使い続ける場合は、先に新しいキーを作って切り替える。サービスアカウントのキーは、サービスアカウントごと削除しても失効する。',
      },
      {
        name: 'Admin API Key',
        displayOrder: 1,
        revocationGuideText:
          'OpenAI Platform の Settings → Organization → Admin keys（platform.openai.com/settings/organization/admin-keys）から対象キーを Revoke する。反映まで最大 15 分かかることがある。組織を管理できるキーのため、失効前に利用箇所の確認を徹底する。',
      },
      {
        // プロジェクトに属さない旧形式のキー。Admin API では列挙できないため手動登録で使う
        name: 'User API Key (legacy)',
        displayOrder: 2,
        revocationGuideText:
          'キーを発行したユーザーで OpenAI Platform にサインインし、プロフィールの User API keys から対象キーを Revoke する。継続して使う場合は、先に Project API Key へ切り替える。',
      },
      {
        name: 'Webhook Signing Secret',
        displayOrder: 3,
        revocationGuideUrl: 'https://developers.openai.com/api/docs/guides/webhooks',
        revocationGuideText:
          'OpenAI Platform のプロジェクトの Webhooks 設定（platform.openai.com/settings/project/webhooks）で、対象の Webhook の署名シークレットをローテーションする。受信側のサーバーの検証に使う値のため、あわせて差し替える。',
      },
    ],
    locationTypes: [],
  },
  {
    name: '1Password',
    integrationType: 'onepassword',
    displayOrder: 8,
    keyTypes: [
      {
        name: 'Service Account Token',
        displayOrder: 0,
        revocationGuideText:
          '1Password の管理画面（Developer → Service Accounts / Directory → Service Accounts）から対象のサービスアカウントを削除する。トークンだけを個別に失効することはできないため、継続利用する場合は作り直して差し替える。',
      },
      {
        name: 'Connect Token',
        displayOrder: 1,
        revocationGuideText:
          '1Password の管理画面（Developer → Infrastructure Secrets Management → Connect）から対象のアクセストークンを Revoke する。Connect サーバーごと廃止する場合はサーバーを削除する。',
      },
      {
        name: 'Events API Token',
        displayOrder: 2,
        revocationGuideText:
          '1Password の管理画面（Integrations → Events Reporting）から対象インテグレーションのトークンを Revoke する。',
      },
    ],
    // 1Password は他サービスの Credential の置き場にもなる。
    // アイテムのカテゴリ（API Credential / Secure Note / Document 等）は区別せず
    // Vault Item 1 種に集約し、詳細は Location 名・メモ側で表現する
    locationTypes: [
      { name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.ONEPASSWORD_VAULT_ITEM], key: LOCATION_TYPE_KEYS.ONEPASSWORD_VAULT_ITEM, displayOrder: 0 },
    ],
  },
  {
    name: 'Notion',
    displayOrder: 9,
    keyTypes: [
      {
        name: 'Internal Integration Secret',
        displayOrder: 0,
        revocationGuideUrl:
          'https://developers.notion.com/guides/connections-and-tokens/internal-connections',
        revocationGuideText:
          'Notion の Developer portal で対象の internal connection（以前の internal integration）を開き、Configuration タブで API トークンを更新する。不要なら connection ごと削除する。操作できるのは作成者・ワークスペースオーナーと、管理を共有されたメンバー。',
      },
      {
        name: 'OAuth Access Token',
        displayOrder: 1,
        revocationGuideText:
          'ワークスペースの 設定 → 接続済みアプリ（Connections）から対象インテグレーションの接続を解除する（解除でトークンは失効する）。',
      },
      {
        name: 'Personal Access Token',
        displayOrder: 2,
        revocationGuideUrl:
          'https://developers.notion.com/guides/connections-and-tokens/personal-access-tokens',
        revocationGuideText:
          '発行した本人が Notion の Developer portal で対象のトークンを Revoke する。ワークスペースの管理者は、Settings → Connections → All personal access tokens からほかの人のトークンも失効できる。失効するとすぐに使えなくなる。発行した人の権限で動き、期限は最長 1 年。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Sentry',
    displayOrder: 10,
    keyTypes: [
      {
        name: 'Organization Token',
        displayOrder: 0,
        revocationGuideUrl: 'https://docs.sentry.io/account/auth-tokens/',
        revocationGuideText:
          'Sentry の Organization Settings → Developer Settings → Organization Tokens から対象のトークンを Revoke する。失効できるのは組織の Owner と Manager のみ。',
      },
      {
        name: 'Service Account Token',
        displayOrder: 1,
        revocationGuideUrl: 'https://docs.sentry.io/organization/service-accounts/',
        revocationGuideText:
          'Sentry の Organization Settings → Service Accounts → 対象アカウントの Access Tokens から該当トークンを Revoke する。操作できるのは組織の Owner と Manager のみ。',
      },
      {
        name: 'Internal Integration Token',
        displayOrder: 2,
        revocationGuideUrl:
          'https://docs.sentry.io/integrations/integration-platform/internal-integration/',
        revocationGuideText:
          'Sentry の Organization Settings → Integrations → Custom Integrations → 対象の Internal Integration のトークン一覧から該当トークンを Revoke する。',
      },
      {
        name: 'Personal Token',
        displayOrder: 3,
        revocationGuideUrl: 'https://docs.sentry.io/account/auth-tokens/',
        revocationGuideText:
          'Sentry の Account Settings → Developer Settings → Personal Tokens から対象のトークンを Revoke する。トークンを作成した本人が操作する。',
      },
      {
        name: 'DSN',
        displayOrder: 4,
        revocationGuideUrl: 'https://docs.sentry.io/concepts/key-terms/dsn-explainer/',
        revocationGuideText:
          'Sentry の対象プロジェクトの設定 → Client Keys (DSN) から該当キーを無効化または削除する。DSN はイベントの送信だけができる公開可能な値だが、無効にするとその DSN を使うアプリのイベントが届かなくなる。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Datadog',
    displayOrder: 11,
    keyTypes: [
      {
        name: 'API Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://docs.datadoghq.com/account_management/api-app-keys/',
        revocationGuideText:
          'Datadog の Organization Settings → API Keys から対象のキーを Revoke する。Agent のメトリクス送信などが止まるため、使用中なら先に新しいキーへ切り替える。誤って失効させた場合は、7 日以内なら元に戻せる。',
      },
      {
        name: 'Application Key',
        displayOrder: 1,
        revocationGuideUrl: 'https://docs.datadoghq.com/account_management/api-app-keys/',
        revocationGuideText:
          'Datadog の Organization Settings → Application Keys（自分のキーは Personal Settings → Application Keys）から対象のキーを Revoke する。サービスアカウントのキーは、Organization Settings → Service Accounts → 対象アカウントの詳細から失効させる。',
      },
      {
        name: 'Service Access Token',
        displayOrder: 2,
        revocationGuideUrl: 'https://docs.datadoghq.com/account_management/service-access-tokens/',
        revocationGuideText:
          'Datadog の Organization Settings → Service Accounts → 対象アカウントの Access Tokens から該当トークンを Revoke する。',
      },
      {
        name: 'Personal Access Token',
        displayOrder: 3,
        revocationGuideUrl: 'https://docs.datadoghq.com/account_management/personal-access-tokens/',
        revocationGuideText:
          'Datadog の Personal Settings → Access Tokens から対象のトークンを Revoke する。ほかのユーザーのトークンは、権限を持つ管理者が Organization Settings → Access Tokens から失効させる。',
      },
      {
        name: 'Client Token',
        displayOrder: 4,
        revocationGuideUrl: 'https://docs.datadoghq.com/account_management/api-app-keys/',
        revocationGuideText:
          'Datadog の Organization Settings → Client Tokens から対象のトークンを削除する。ブラウザやモバイルアプリに埋め込む公開前提の値だが、削除するとそのトークンを使うアプリからデータが届かなくなり、元に戻せない。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'LaunchDarkly',
    displayOrder: 12,
    keyTypes: [
      {
        name: 'SDK Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://launchdarkly.com/docs/home/account/environment/keys',
        revocationGuideText:
          'LaunchDarkly の Organization settings → SDK keys で対象のプロジェクトと環境を選び、該当キーのメニューから Delete key を選ぶ。使用中のキーを消すとアプリの認証が失敗し、フラグが既定値に戻るため、先に新しいキーへ切り替える。',
      },
      {
        name: 'Service Token',
        displayOrder: 1,
        revocationGuideUrl: 'https://launchdarkly.com/docs/home/account/api-clone-delete',
        revocationGuideText:
          'LaunchDarkly の Organization settings → Authorization → Tokens から、対象トークンのメニューで Delete token を選ぶ。',
      },
      {
        name: 'Personal Access Token',
        displayOrder: 2,
        revocationGuideUrl: 'https://launchdarkly.com/docs/home/account/api-clone-delete',
        revocationGuideText:
          'LaunchDarkly の Organization settings → Authorization → Tokens から、対象トークンのメニューで Delete token を選ぶ。ほかのメンバーのトークンも管理者なら削除できる。作成者をメンバーから外した場合も無効になる。',
      },
      {
        name: 'Relay Proxy Configuration Key',
        displayOrder: 3,
        revocationGuideUrl: 'https://launchdarkly.com/docs/sdk/relay-proxy/automatic-configuration',
        revocationGuideText:
          'LaunchDarkly の Organization settings → Relay proxy から対象の設定を探し、キーをリセットするか設定ごと削除する（API なら Reset Relay Proxy configuration key）。リセットしたら Relay Proxy 側のキーも差し替える。',
      },
      {
        name: 'Mobile Key',
        displayOrder: 4,
        revocationGuideUrl: 'https://launchdarkly.com/docs/home/account/environment/keys',
        revocationGuideText:
          'LaunchDarkly の Organization settings → SDK keys で対象のプロジェクトと環境を選び、該当キーのメニューから Delete key を選ぶ。モバイルアプリに埋め込む公開前提の値だが、削除するとそのキーを使うアプリのフラグが既定値に戻る。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Zendesk',
    displayOrder: 13,
    keyTypes: [
      {
        name: 'API Token',
        displayOrder: 0,
        revocationGuideUrl: 'https://support.zendesk.com/hc/en-us/articles/4408889192858',
        revocationGuideText:
          'Zendesk の Admin Center → Apps and integrations → APIs → API tokens から対象のトークンを Deactivate し、影響がないことを確認してから Delete する（削除は元に戻せない）。API トークンは 2027 年 4 月 30 日までにすべて使えなくなるため、使用中なら OAuth アクセストークンへ移行する。',
      },
      {
        name: 'OAuth Access Token',
        displayOrder: 1,
        revocationGuideUrl: 'https://support.zendesk.com/hc/en-us/articles/8889508417946',
        revocationGuideText:
          'Zendesk の Admin Center → Apps and integrations → APIs → OAuth clients → 対象クライアントの View tokens から該当トークンを Delete する。クライアントごと削除すると、発行済みのトークンもすべて失効する。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Braze',
    displayOrder: 14,
    keyTypes: [
      {
        name: 'REST API Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://www.braze.com/docs/api/basics',
        revocationGuideText:
          'Braze の Settings → APIs and Identifiers → API Keys から対象のキーを削除する。権限は作成後に変更できないため、継続利用する場合は新しいキーを作って切り替えてから古いキーを消す。',
      },
      {
        name: 'SDK Authentication Key',
        displayOrder: 1,
        revocationGuideUrl:
          'https://www.braze.com/docs/developer_guide/sdk_integration/authentication',
        revocationGuideText:
          'Braze の Settings → App Settings → 対象アプリの SDK Authentication から、該当する公開鍵の Manage → Delete Public Key を選ぶ。プライマリの鍵は削除できないため、先に別の鍵を Make Primary Key でプライマリにする。自社サーバーに置いた秘密鍵も破棄する。',
      },
      {
        name: 'SDK API Key',
        displayOrder: 2,
        revocationGuideUrl: 'https://www.braze.com/docs/api/basics',
        revocationGuideText:
          'アプリやサイトに埋め込む公開前提の値で、データの送信とアプリ内メッセージなどの取得にしか使えないため、漏洩しても失効は不要。なりすましを防ぐには SDK Authentication を有効にする。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Netlify',
    displayOrder: 15,
    keyTypes: [
      {
        name: 'Personal Access Token',
        displayOrder: 0,
        revocationGuideUrl:
          'https://docs.netlify.com/manage/workspaces-and-account/personal-user-settings/overview/',
        revocationGuideText:
          'Netlify の User settings → Applications → Personal access tokens から対象のトークンを削除する。トークンを作成した本人が操作する。パスワードをリセットすると、それ以前に作ったトークンはすべて無効になる。',
      },
      {
        name: 'OAuth Application Secret',
        displayOrder: 1,
        revocationGuideUrl:
          'https://docs.netlify.com/manage/workspaces-and-account/personal-user-settings/overview/',
        revocationGuideText:
          'Netlify の User settings → Applications → OAuth applications から対象のアプリを削除する。使用中のアプリは Netlify で認証できなくなるため、継続利用する場合は先に別のアプリを登録して切り替える。',
      },
      {
        name: 'Build Hook URL',
        displayOrder: 2,
        revocationGuideUrl: 'https://docs.netlify.com/build/configure-builds/build-hooks/',
        revocationGuideText:
          'Netlify の対象プロジェクトの Project configuration → Developer settings → Continuous deployment → Build hooks から該当のフックを削除する。URL を知っていれば誰でもビルドを開始できる。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Elastic Cloud',
    displayOrder: 16,
    keyTypes: [
      {
        name: 'Elastic Cloud API Key',
        displayOrder: 0,
        revocationGuideUrl:
          'https://www.elastic.co/docs/deploy-manage/api-keys/elastic-cloud-api-keys',
        revocationGuideText:
          'Elastic Cloud の Organization → API keys から対象のキーを探し、Actions のゴミ箱アイコンで失効させる。キーは組織に属するため、作成者が組織を離れても有効なまま残る。',
      },
      {
        name: 'Elasticsearch API Key',
        displayOrder: 1,
        revocationGuideUrl:
          'https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys',
        revocationGuideText:
          '対象のデプロイの Kibana で API keys の管理画面を開き、該当キーを Delete する。既定では期限がないため、不要になったものは必ず削除する。サーバーレスのプロジェクトも同じ画面で操作する。',
      },
      {
        name: 'Fleet Enrollment Token',
        displayOrder: 2,
        revocationGuideUrl: 'https://www.elastic.co/docs/reference/fleet/fleet-enrollment-tokens',
        revocationGuideText:
          'Kibana の Fleet → Enrollment tokens から対象のトークンを Revoke する。新しい Elastic Agent を登録できなくなるが、登録済みの Agent はそのまま動き続ける。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Atlassian',
    displayOrder: 17,
    keyTypes: [
      {
        name: 'API Token',
        displayOrder: 0,
        revocationGuideUrl:
          'https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/',
        revocationGuideText:
          'Atlassian アカウントの API トークン画面（id.atlassian.com/manage-profile/security/api-tokens）で対象のトークンを Revoke する。管理対象アカウントのトークンは、組織の管理者が Atlassian Administration の Directory → Users → 対象ユーザーの Security タブからも失効できる。失効は元に戻せない。',
      },
      {
        name: 'Organization API Key',
        displayOrder: 1,
        revocationGuideUrl:
          'https://support.atlassian.com/organization-administration/docs/manage-an-organization-with-the-admin-apis/',
        revocationGuideText:
          'Atlassian Administration（admin.atlassian.com）の Organization settings → API keys から対象のキーを Revoke する。反映まで最大 10 分かかり、元に戻せない。ユーザー管理など組織全体を操作できる強いキーのため、漏洩時は最優先で失効させる。',
      },
      {
        name: 'Service Account API Token',
        displayOrder: 2,
        revocationGuideUrl:
          'https://support.atlassian.com/user-management/docs/manage-api-tokens-for-service-accounts/',
        revocationGuideText:
          'Atlassian Administration の Directory → Service accounts → 対象アカウントの Credentials から該当トークンを Revoke する。反映まで最大 10 分かかり、元に戻せない。サービスアカウントごと削除すると、その認証情報もすべて削除される。',
      },
      {
        name: 'Service Account OAuth Credential',
        displayOrder: 3,
        revocationGuideUrl:
          'https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/',
        revocationGuideText:
          'Atlassian Administration の Directory → Service accounts → 対象アカウントの Credentials から該当する OAuth 2.0 の認証情報を Revoke する。元に戻せないため、継続利用する場合は先に新しい認証情報を作って切り替える。',
      },
      {
        name: 'OAuth App Client Secret',
        displayOrder: 4,
        revocationGuideUrl: 'https://developer.atlassian.com/cloud/confluence/oauth-2-3lo-apps/',
        revocationGuideText:
          'Atlassian の developer console で対象のアプリを開き、Settings → Delete app からアプリを削除する。インストール済みのアプリは削除できないため、先に利用先のサイトからアンインストールする。継続利用する場合は、先に別のアプリを作って切り替える。',
      },
      {
        name: 'Bitbucket Access Token',
        displayOrder: 5,
        revocationGuideUrl:
          'https://support.atlassian.com/bitbucket-cloud/docs/revoke-a-repository-access-token/',
        revocationGuideText:
          'Bitbucket の対象リポジトリ・プロジェクト・ワークスペースの設定 → Security → Access tokens から該当トークンを Revoke する。使用中の CI/CD などは接続できなくなり、元に戻せない。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Devin',
    integrationType: 'devin',
    displayOrder: 18,
    keyTypes: [
      {
        name: 'Service User API Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://docs.devin.ai/api-reference/authentication',
        revocationGuideText:
          'Devin の Settings → Devin API → Service users で、対象の service user を Delete service user で削除する（キーはすぐに使えなくなる）。画面からキーだけを失効することはできないため、使い続ける場合は service user を作り直して差し替える。',
      },
      {
        name: 'Personal Access Token',
        displayOrder: 1,
        revocationGuideUrl: 'https://docs.devin.ai/api-reference/personal-access-tokens',
        revocationGuideText:
          'Devin の Settings → Devin API で、対象の Personal Access Token を Revoke する。発行した本人の権限で動くため、本人の業務に影響がないかも確認する。',
      },
      {
        name: 'Legacy API Key',
        displayOrder: 2,
        revocationGuideUrl: 'https://docs.devin.ai/api-reference/getting-started/migration-guide',
        revocationGuideText:
          'Devin の Settings → API Keys（app.devin.ai/settings/api-keys）から対象のキーを失効する。apk_ で始まる旧形式のキーは非推奨のため、使い続ける場合は service user のキーへ移行する。',
      },
    ],
    locationTypes: [{ name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.DEVIN_SECRET], key: LOCATION_TYPE_KEYS.DEVIN_SECRET, displayOrder: 0 }],
  },
  {
    name: 'Box',
    displayOrder: 19,
    keyTypes: [
      {
        name: 'OAuth App Client Secret',
        displayOrder: 0,
        revocationGuideUrl: 'https://developer.box.com/guides/authentication',
        revocationGuideText:
          'Box の Developer Console で対象のアプリを開き、Configuration タブでクライアントシークレットを再生成する。古いシークレットはその時点で無効になり、新旧を並行して使えないため、利用先をすぐに更新できるよう準備してから行う。発行済みのアクセストークンは期限まで使えることがある。',
      },
      {
        name: 'JWT Private Key',
        displayOrder: 1,
        revocationGuideUrl: 'https://developer.box.com/guides/authentication/jwt/jwt-setup',
        revocationGuideText:
          'Box の Developer Console で対象のアプリを開き、Configuration タブの Add and Manage Public Keys から、秘密鍵と対になる公開鍵を削除する。継続利用する場合は、先に新しい鍵ペアを登録して利用先を切り替える。鍵ペアの生成時にダウンロードした設定ファイル（config.json）にはアプリの情報も含まれるため、ファイルごと漏洩した場合はクライアントシークレットも再生成する。',
      },
      {
        name: 'App Token',
        displayOrder: 2,
        revocationGuideUrl: 'https://developer.box.com/guides/authentication/app-token/rollover',
        revocationGuideText:
          'Box の Developer Console で対象のアプリを開き、Configuration タブで該当する App Token を Revoke する。Primary と Secondary の 2 つを同時に有効にできるため、継続利用する場合は、もう一方を生成して利用先を切り替えてから失効させる。',
      },
      {
        name: 'Webhook Signature Key',
        displayOrder: 3,
        revocationGuideUrl: 'https://developer.box.com/guides/webhooks/v2/signatures-v2',
        revocationGuideText:
          'Box の Developer Console で対象のアプリを開き、Webhooks タブの Manage signature keys から該当するキーを Reset する。Primary と Secondary の 2 つがあるため、1 つずつ更新すれば Webhook の検証を止めずに切り替えられる。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'App Store Connect',
    displayOrder: 20,
    keyTypes: [
      {
        name: 'Team API Key',
        displayOrder: 0,
        revocationGuideUrl:
          'https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/',
        revocationGuideText:
          'App Store Connect の Users and Access → Integrations → App Store Connect API → Team Keys で Edit を押し、対象のキーを選んで Revoke Key で失効する（Account Holder か Admin の権限が必要）。元に戻せない。すべてのアプリに効くキーのため、使い続ける場合は先に新しいキーを作って切り替える。',
      },
      {
        name: 'Individual API Key',
        displayOrder: 1,
        revocationGuideUrl:
          'https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/',
        revocationGuideText:
          '発行した本人が、App Store Connect 右上のユーザー名 → Edit Profile → Individual API Key で Revoke する。Account Holder か Admin は、Users and Access → Integrations → App Store Connect API → Individual Keys からも失効できる。元に戻せない。有効なキーは 1 人 1 つまでのため、作り直す場合は失効してから新しいキーを発行する。',
      },
      {
        name: 'In-App Purchase Key',
        displayOrder: 2,
        revocationGuideUrl:
          'https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/generate-keys-for-in-app-purchases/',
        revocationGuideText:
          'App Store Connect の Users and Access → Integrations → Keys の In-App Purchase で Edit を押し、対象のキーを選んで Revoke Key で失効する。元に戻せない。使い続ける場合は、先に新しいキーを作って切り替える。',
      },
      {
        name: 'Primary Shared Secret',
        displayOrder: 3,
        revocationGuideUrl:
          'https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/generate-a-shared-secret-to-verify-receipts/',
        revocationGuideText:
          'App Store Connect の Users and Access → Integrations → Keys の Shared Secret で再生成し、古い値を無効にする。この値を使うすべてのアプリのレシート検証に影響する。新しい値が有効になるまで最大 24 時間かかるため、それまでは新しい値で失敗したら古い値で検証する。',
      },
      {
        name: 'App-Specific Shared Secret',
        displayOrder: 4,
        revocationGuideUrl:
          'https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/generate-a-shared-secret-to-verify-receipts/',
        revocationGuideText:
          'App Store Connect の Apps → 対象のアプリ → App Information → App-Specific Shared Secret の Manage から Regenerate で再生成し、古い値を無効にする。削除はできない。新しい値が有効になるまで最大 24 時間かかる。',
      },
      {
        name: 'Webhook Secret',
        displayOrder: 5,
        revocationGuideUrl:
          'https://developer.apple.com/help/app-store-connect/manage-your-team/manage-webhooks/',
        revocationGuideText:
          'App Store Connect の Users and Access → Integrations → Additional の Webhooks で対象の Webhook を開き、Secret を新しい値に変えて Save する。すぐに反映されるため、受信側のサーバーの値も同時に更新する。Webhook 自体が不要なら Delete Webhook で削除する（元に戻せない）。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'SendGrid',
    displayOrder: 21,
    // Event Webhook の署名検証に使うのは公開鍵（秘密の値ではない）ため、キータイプに含めない
    keyTypes: [
      {
        name: 'API Key',
        displayOrder: 0,
        revocationGuideUrl:
          'https://www.twilio.com/docs/sendgrid/ui/account-and-settings/api-keys',
        revocationGuideText:
          'SendGrid の Settings → API Keys で対象のキーのアクションメニューから Delete を選び、削除する。元に戻せず、このキーを使う API の呼び出しは拒否される。SMTP 送信のパスワードにも同じキーを使うため、継続利用する場合は、先に新しいキーを作って API と SMTP の利用先を切り替える。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'PagerDuty',
    displayOrder: 22,
    keyTypes: [
      {
        name: 'General Access REST API Key',
        displayOrder: 0,
        revocationGuideUrl: 'https://support.pagerduty.com/main/docs/api-access-keys',
        revocationGuideText:
          'PagerDuty の Integrations → Developer Tools → API Access Keys から対象のキーを Disable し、影響がないことを確認してから削除する。Disable したキーは再び有効にできるが、削除は元に戻せない。',
      },
      {
        name: 'User Token REST API Key',
        displayOrder: 1,
        revocationGuideUrl: 'https://support.pagerduty.com/main/docs/api-access-keys',
        revocationGuideText:
          'PagerDuty のユーザーアイコン → My Profile → User Settings の API Access で、対象のキーを Remove する。削除は元に戻せない。ほかのユーザーのキーは Account Owner か管理者が削除できる（Account Owner と管理者のキーは本人だけが削除できる）。',
      },
      {
        name: 'Integration Key',
        displayOrder: 2,
        revocationGuideUrl: 'https://support.pagerduty.com/main/docs/services-and-integrations',
        revocationGuideText:
          'PagerDuty の Services → Service Directory → 対象サービスの Integrations タブで該当するインテグレーションの Edit Integration を開き、Generate a new integration key で再生成する。古いキーは確定した時点で無効になり、送信元からのアラートが届かなくなるため、すぐに差し替えられるよう準備してから行う。使わない場合はインテグレーションごと削除する。Event Orchestration のキーは、対象の Orchestration の Integrations タブで管理する。',
      },
      {
        name: 'OAuth App Client Secret',
        displayOrder: 3,
        revocationGuideUrl:
          'https://developer.pagerduty.com/docs/f59fdbd94ceab-o-auth-functionality',
        revocationGuideText:
          'PagerDuty の Integrations → Developer Tools → App Registration で対象のアプリを開き、OAuth の Manage → Client タブで、先に Revoke All Tokens で発行済みのトークンをすべて失効させ、続けて OAuth 機能を Delete する。OAuth 機能を削除しただけでは、発行済みのトークンは失効しない。継続利用する場合は OAuth 機能を追加し直し、新しいクライアント ID とシークレットに差し替えて、アプリを再認可する。',
      },
      {
        name: 'Webhook Signing Secret',
        displayOrder: 4,
        revocationGuideUrl: 'https://support.pagerduty.com/main/docs/webhooks',
        revocationGuideText:
          'PagerDuty の Integrations → Generic Webhooks (v3) から対象の Webhook を Delete する。継続利用する場合は、先に新しい Webhook を作成し、受信側の検証用シークレットを切り替えてから古いものを削除する（両方が有効な間は同じイベントが重複して届く）。',
      },
    ],
    locationTypes: [],
  },
  {
    name: 'Apple Developer',
    displayOrder: 23,
    keyTypes: [
      {
        name: 'APNs Auth Key',
        displayOrder: 0,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/keys/revoke-edit-and-download-keys/',
        revocationGuideText:
          'Apple Developer の Certificates, Identifiers & Profiles → Keys で対象のキーを開き、Revoke する（Account Holder か Admin の権限が必要）。複数のアプリで共用でき、1 つのキーに他のサービスも設定できるため、先に影響範囲を確認する。使い続ける場合は、新しいキーを作って切り替えてから失効させる。',
      },
      {
        name: 'Sign in with Apple Key',
        displayOrder: 1,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/keys/revoke-edit-and-download-keys/',
        revocationGuideText:
          'Apple Developer の Certificates, Identifiers & Profiles → Keys で対象のキーを開き、Revoke する（Account Holder か Admin の権限が必要）。使い続ける場合は、新しいキーを作って切り替えてから失効させる。1 つの primary App ID に設定できるキーは 2 つまで。',
      },
      {
        name: 'Other Service Key',
        displayOrder: 2,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/keys/revoke-edit-and-download-keys/',
        revocationGuideText:
          'MusicKit・WeatherKit・DeviceCheck などに使うキー。Apple Developer の Certificates, Identifiers & Profiles → Keys で対象のキーを開き、Revoke する（Account Holder か Admin の権限が必要）。1 つのキーに複数のサービスを設定できるため、先に影響範囲を確認し、使い続ける場合は新しいキーに切り替えてから失効させる。',
      },
      {
        name: 'Development Certificate',
        displayOrder: 3,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/certificates/revoke-a-certificate/',
        revocationGuideText:
          'Apple Developer の Certificates, Identifiers & Profiles → Certificates で対象の証明書を選び、Revoke する。自分の開発用証明書は本人も失効できる。この証明書を含むプロビジョニングプロファイルは無効になるため、新しい証明書で更新する。',
      },
      {
        name: 'Distribution Certificate',
        displayOrder: 4,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/certificates/revoke-a-certificate/',
        revocationGuideText:
          'Apple Developer の Certificates, Identifiers & Profiles → Certificates で対象の証明書を選び、Revoke する（Account Holder か Admin の権限が必要）。この証明書を含むプロビジョニングプロファイルは無効になる。App Store で公開中のアプリには影響しないが、この証明書で署名したアプリは新たにアップロードできなくなる。社内配布（in-house）のアプリは起動できなくなるため、先に新しい証明書で署名した版を配布する。',
      },
      {
        name: 'Developer ID Certificate',
        displayOrder: 5,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/reference/revoking-privileges/',
        revocationGuideText:
          'Apple Developer の画面からは失効できない。product-security@apple.com にメールで失効を依頼する。失効すると、この証明書で署名したアプリを新たにインストールできなくなるため、秘密鍵が漏洩した場合に限って依頼する。',
      },
      {
        name: 'Push Services Certificate',
        displayOrder: 6,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/certificates/revoke-a-certificate/',
        revocationGuideText:
          'Apple Developer の Certificates, Identifiers & Profiles → Certificates で対象の証明書を選び、Revoke する（Account Holder か Admin の権限が必要）。失効するとプッシュ通知を送れなくなるため、使い続ける場合は、先に新しい証明書か APNs Auth Key に切り替える。',
      },
      {
        name: 'Apple Pay Certificate',
        displayOrder: 7,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/certificates/revoke-a-certificate/',
        revocationGuideText:
          'Apple Developer の Certificates, Identifiers & Profiles → Certificates で対象の証明書を選び、Revoke する（Account Holder か Admin の権限が必要）。Payment Processing Certificate を失効するとアプリと Web サイトの、Merchant Identity Certificate を失効すると Web サイトの Apple Pay 決済が失敗するため、先に新しい証明書へ切り替える。',
      },
      {
        name: 'Pass Type ID Certificate',
        displayOrder: 8,
        revocationGuideUrl:
          'https://developer.apple.com/help/account/reference/revoking-privileges/',
        revocationGuideText:
          'Apple Developer の画面からは失効できない。product-security@apple.com にメールで失効を依頼する。失効すると発行済みのパスも正しく動かなくなるため、先に新しい証明書を作って切り替える。',
      },
      {
        name: 'Enterprise Program API Key',
        displayOrder: 9,
        revocationGuideUrl: 'https://developer.apple.com/help/account/keys/enterprise-program-api/',
        revocationGuideText:
          'Apple Developer Enterprise Program の Users and Access → Integrations で Edit を押し、対象のキーを選んで Revoke Key で失効する（Account Holder か Admin の権限が必要）。元に戻せないため、使い続ける場合は先に新しいキーを作って切り替える。',
      },
    ],
    locationTypes: [],
  },
  {
    // seiton 自身。インテグレーション接続時に預かる認証情報の設置先として使う
    // （spec-integration-credential-self-management.md）。keyTypes が空なのは
    // seiton が発行する API トークンを台帳に載せないため（docs/adr/028-api-tokens-outside-inventory.md）
    name: 'seiton',
    displayOrder: 24,
    keyTypes: [],
    locationTypes: [
      {
        name: LOCATION_TYPE_NAMES[LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE],
        key: LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE,
        displayOrder: 0,
      },
    ],
  },
]
