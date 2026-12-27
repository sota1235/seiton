/**
 * デプロイされているバージョン情報。
 *
 * 値は Docker イメージのビルド時に build-arg → ENV として焼き込まれる
 * （`apps/web/Dockerfile` と sota1235/seiton-deployer の `deploy-staging.yml`）。
 * イメージ自身がバージョンを持つため、Cloud Run の環境変数設定とズレることがない。
 *
 * ローカル開発では未設定になり、`isBuilt: false` として扱う。
 */

export type DeploymentInfo = {
  /** コミットハッシュ全体。未設定なら null */
  commitSha: string | null
  /** 表示用の短縮ハッシュ（先頭 7 文字）。未設定なら null */
  shortCommitSha: string | null
  /** デプロイ元のブランチ名。未設定なら null */
  branch: string | null
  /** ビルド日時（ISO 8601）。未設定なら null */
  builtAt: string | null
  /** GitHub のコミットページ URL。リポジトリかコミットが不明なら null */
  commitUrl: string | null
  /** ビルド済みイメージから起動しているか（false ならローカル開発） */
  isBuilt: boolean
}

/** 空文字・未設定・プレースホルダを null に正規化する */
function readEnv(name: string): string | null {
  const value = process.env[name]
  if (!value) return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function getDeploymentInfo(): DeploymentInfo {
  const commitSha = readEnv('GIT_COMMIT_SHA')
  const branch = readEnv('GIT_BRANCH')
  const builtAt = readEnv('BUILD_TIME')
  // GitHub Actions の GITHUB_REPOSITORY（"owner/repo"）をそのまま焼き込む
  const repository = readEnv('GIT_REPOSITORY')

  // owner/repo 以外の形は URL を組み立てない（リンク先が壊れるため）
  const isValidRepository = repository !== null && /^[\w.-]+\/[\w.-]+$/.test(repository)

  return {
    commitSha,
    shortCommitSha: commitSha ? commitSha.slice(0, 7) : null,
    branch,
    builtAt,
    commitUrl:
      commitSha && isValidRepository
        ? `https://github.com/${repository}/commit/${commitSha}`
        : null,
    isBuilt: commitSha !== null,
  }
}
