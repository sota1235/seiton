// DB 接続の副作用を避けるためサブパスから import する（この層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'
import { devinSecretsUrl } from '@seiton/shared'

const e = encodeURIComponent

/**
 * Location の実態（外部サービス側の設定ページ）へのリンクを、
 * ロケーションタイプと path から組み立てる。
 *
 * path の形式はスキャナが書き込む値に依存する:
 *   - github_org_secret:  "{org}"
 *   - github_repo_secret: "{org}/{repo}"
 *   - github_env_secret:  "{org}/{repo}/{environment}"
 *   - gcp_secret_manager: "{project}/{secret}"
 *   - cloudflare_workers_secret: "{accountId}/{scriptName}/{secretName}"
 *   - devin_secret: "{orgId}/{secretName}"（secretName は "/" を含みうる）
 *   - aws_secrets_manager: "{region}/{secretName}"（secretName は "/" を含みうる）
 *
 * NOTE: onepassword_vault_item はここでは組み立てない。URL に組織ごとのアカウント URL
 * （integrations.config）が必要で path だけからは導出できないため、onepassword.ts が
 * `onepasswordVaultItemUrl`（@seiton/shared）で直接組み立てる。
 *
 * 形式が想定と異なる場合や未対応のタイプは null を返す（誤ったリンクを出さない）。
 */
export function buildLocationConfigUrl(locationType: string, path: string): string | null {
  const segments = path.split('/')
  if (segments.some((segment) => segment === '')) return null

  switch (locationType) {
    case LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET: {
      const [org, ...rest] = segments
      if (!org || rest.length > 0) return null
      return `https://github.com/organizations/${e(org)}/settings/secrets/actions`
    }
    case LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET: {
      const [org, repo, ...rest] = segments
      if (!org || !repo || rest.length > 0) return null
      return `https://github.com/${e(org)}/${e(repo)}/settings/secrets/actions`
    }
    case LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET: {
      // 環境ごとの設定ページは environment の数値 ID を要求し、スキャン結果からは組み立てられない。
      // 環境一覧ページまでを案内する（環境名に / を含む場合も同じ URL になる）
      const [org, repo, ...environment] = segments
      if (!org || !repo || environment.length === 0) return null
      return `https://github.com/${e(org)}/${e(repo)}/settings/environments`
    }
    case LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER: {
      const [project, secret, ...rest] = segments
      if (!project || !secret || rest.length > 0) return null
      return `https://console.cloud.google.com/security/secret-manager/secret/${e(secret)}/versions?project=${e(project)}`
    }
    case LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET: {
      // シークレット個別のページはないため、Worker の設定ページ（Variables and Secrets）までを案内する
      const [accountId, scriptName, ...secret] = segments
      if (!accountId || !scriptName || secret.length === 0) return null
      return `https://dash.cloudflare.com/${e(accountId)}/workers/services/view/${e(scriptName)}/production/settings`
    }
    case LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER: {
      // シークレット名は "/" を含みうる（例: "prod/db-password"）ため残りを結合する
      const [region, ...secretName] = segments
      if (!region || secretName.length === 0) return null
      return `https://${e(region)}.console.aws.amazon.com/secretsmanager/secret?name=${e(secretName.join('/'))}&region=${e(region)}`
    }
    case LOCATION_TYPE_KEYS.DEVIN_SECRET: {
      // 組織やシークレットを指定できる URL は公開されていないため、Secrets の管理ページまでを案内する
      const [organizationId, ...secretName] = segments
      if (!organizationId || secretName.length === 0) return null
      return devinSecretsUrl()
    }
    default:
      return null
  }
}
