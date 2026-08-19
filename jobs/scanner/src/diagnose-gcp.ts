/**
 * Google Cloud スキャンの疎通診断スクリプト。
 *
 * スキャナー本体（src/gcp.ts）はエラーを握りつぶして空配列を返すため、
 * 「スキャンは成功したが 0 件」という結果からは原因が分からない。
 * このスクリプトはスキャナーと同じ API 呼び出しを行い、失敗したものを
 * ステータスコード付きでそのまま出力する。
 *
 * 使い方:
 *   pnpm --filter @seiton/scanner run diagnose:gcp -- \
 *     --key ./seiton-scan-key.json --org 123456789012
 *
 *   pnpm --filter @seiton/scanner run diagnose:gcp -- \
 *     --key ./seiton-scan-key.json --project my-project-id
 *
 * オプション:
 *   --key <path>       サービスアカウントキー JSON のパス（必須）
 *   --org <id>         組織 ID（数値）。組織スキャンの診断を行う
 *   --project <id>     プロジェクト ID。単一プロジェクトスキャンの診断を行う
 *   --max-projects <n> プロジェクト単位の診断を行う上限（デフォルト: 10）
 */
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { X509Certificate, createPublicKey } from 'node:crypto'
import { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import { ProjectsClient, FoldersClient, OrganizationsClient } from '@google-cloud/resource-manager'
import { iam as iamApi, auth as googleAuth, type iam_v1 } from '@googleapis/iam'
import { apikeys as apikeysApi, type apikeys_v2 } from '@googleapis/apikeys'
import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  normalizeServiceAccountKeyJson,
} from '@seiton/shared/gcp-service-account-key'
import {
  fetchAPIKeys,
  fetchOrganizationProjects,
  fetchSecretManagerSecrets,
  fetchServiceAccountKeys,
  fetchServiceAccounts,
} from './gcp-fetch'
import { describeError, hint, judgeKeyMatch, parseDiagnoseArgs } from './diagnose-gcp-helpers'

const ok = (label: string, detail: string) => console.log(`  ✅ ${label}: ${detail}`)
const ng = (label: string, err: unknown) => {
  console.log(`  ❌ ${label}: ${describeError(err)}`)
  const h = hint(err)
  if (h) console.log(`     → ${h}`)
}

async function diagnoseProject(
  projectId: string,
  clients: { iam: iam_v1.Iam; apiKeys: apikeys_v2.Apikeys; secretManager: SecretManagerServiceClient },
): Promise<void> {
  console.log(`\n── project: ${projectId}`)

  // スキャナー本体と同じ fetch 関数を使う（ページネーション込みで同一件数になる）。
  // fetch 関数はエラーを logScannerError で表示して空配列を返すため、
  // ここでは件数の報告のみ行い、エラー詳細は fetch 側のログに任せる

  const secrets = await fetchSecretManagerSecrets(clients.secretManager, projectId)
  ok('Secret Manager secrets', `${secrets.length} 件`)

  const serviceAccounts = await fetchServiceAccounts(clients.iam, projectId)
  ok('Service accounts', `${serviceAccounts.length} 件`)

  if (serviceAccounts.length > 0) {
    const keyResults = await Promise.all(
      serviceAccounts.map((sa) => fetchServiceAccountKeys(clients.iam, projectId, sa.email, sa.uniqueId)),
    )
    ok('SA keys (USER_MANAGED)', `${keyResults.flat().length} 件`)
  }

  const apiKeys = await fetchAPIKeys(clients.apiKeys, projectId)
  ok('API keys', `${apiKeys.length} 件`)
}

/**
 * 手元の秘密鍵が、Google がそのサービスアカウント用に公開している公開鍵と
 * 一致するかを確認する（認証不要の公開エンドポイントを参照する）。
 *
 * 認証が通らない場合に「鍵が壊れている / 削除されている」のか
 * 「権限や API の問題」なのかを、トークンを取らずに切り分けられる。
 */
async function diagnoseKeyAgainstGoogle(
  clientEmail: string,
  privateKeyId: string | null,
  privateKeyPem: string,
): Promise<void> {
  const url = `https://www.googleapis.com/robot/v1/metadata/x509/${encodeURIComponent(clientEmail)}`

  let certs: Record<string, string>
  try {
    const res = await fetch(url)
    if (!res.ok) {
      ng('Google 側の公開鍵の取得', new Error(`${res.status} ${res.statusText}`))
      if (res.status === 404) {
        console.log('     → サービスアカウントが存在しない可能性があります')
      }
      return
    }
    certs = (await res.json()) as Record<string, string>
  } catch (err) {
    ng('Google 側の公開鍵の取得', err)
    return
  }

  const publishedIds = Object.keys(certs)

  // 手元の秘密鍵に対応する公開鍵（SPKI DER）
  const localSpki = createPublicKey(privateKeyPem).export({ type: 'spki', format: 'der' })
  const matchedId = publishedIds.find((id) => {
    try {
      const certPem = certs[id]
      if (!certPem) return false
      const certSpki = new X509Certificate(certPem).publicKey.export({ type: 'spki', format: 'der' })
      return certSpki.equals(localSpki)
    } catch {
      return false
    }
  })

  const judged = judgeKeyMatch(matchedId, privateKeyId, publishedIds)

  switch (judged.kind) {
    case 'matched':
      ok('Google 側の公開鍵との照合', `key id ${judged.keyId} と一致しました`)
      return
    case 'matched_without_key_id':
      ok('Google 側の公開鍵との照合', `key id ${judged.keyId} と一致しました（JSON に private_key_id なし）`)
      return
    case 'key_id_mismatch':
      ng(
        'Google 側の公開鍵との照合',
        new Error(`鍵は有効ですが private_key_id が一致しません（実際は ${judged.actualKeyId}）`),
      )
      console.log('     → JSON の private_key と private_key_id が別の鍵のものになっています')
      return
    case 'not_found':
      ng('Google 側の公開鍵との照合', new Error('手元の鍵に対応する公開鍵が Google 側にありません'))
      console.log(`     → JSON の private_key_id: ${privateKeyId ?? '(不明)'}`)
      console.log(`     → Google 側に存在する key id: ${judged.publishedIds.join(', ') || '(なし)'}`)
      console.log('     → このキーは削除済みか、JSON の中身が壊れています。キーを作り直してください')
  }
}

async function main(): Promise<void> {
  const parsedArgs = parseDiagnoseArgs(process.argv.slice(2))
  if (!parsedArgs.ok) {
    console.error(parsedArgs.error)
    process.exit(1)
  }
  const args = parsedArgs.args

  if (!args.key) {
    console.error('--key <service account key json path> は必須です')
    process.exit(1)
  }
  if (!args.org && !args.project) {
    console.error('--org もしくは --project のいずれかを指定してください')
    process.exit(1)
  }

  // pnpm --filter 経由だと cwd が jobs/scanner になるため、相対パスは
  // コマンドを叩いたディレクトリ（pnpm が INIT_CWD に入れる）から解決する
  const keyPath = isAbsolute(args.key)
    ? args.key
    : resolve(process.env['INIT_CWD'] ?? process.cwd(), args.key)

  let raw: string
  try {
    raw = readFileSync(keyPath, 'utf-8')
  } catch {
    console.error(`サービスアカウントキーを読み込めませんでした: ${keyPath}`)
    console.error('--key にはコマンドを実行したディレクトリからの相対パス、または絶対パスを指定してください')
    process.exit(1)
  }
  console.log('=== 認証情報 ===')
  console.log(`  key file        : ${keyPath}`)

  // 鍵そのものが壊れていると、以降の全ての呼び出しが
  // `error:1E08010C:DECODER routines::unsupported` になる。
  // 権限や API の問題と区別できるよう、JSON パースも含めて先に鍵単体を検証する
  const normalized = normalizeServiceAccountKeyJson(raw)
  if (!normalized.ok) {
    ng('キーの検証', new Error(SERVICE_ACCOUNT_KEY_ERROR_MESSAGES[normalized.error]))
    console.log('     → seiton に登録済みのキーも同じものであれば、それがスキャン 0 件の原因です')
    console.log('     → Google Cloud からキー JSON をダウンロードし直し、内容をそのまま貼り直してください')
    process.exit(1)
  }

  // 正規化後の鍵で以降の診断を行う（literal な \n 等はここで修復済み）
  const normalizedCredentials = normalized.credentials
  const credentials = {
    client_email: normalized.clientEmail,
    project_id: typeof normalizedCredentials['project_id'] === 'string' ? normalizedCredentials['project_id'] : undefined,
    private_key_id: normalized.privateKeyId ?? undefined,
  }

  console.log(`  service account : ${credentials.client_email}`)
  console.log(`  key の所属 project: ${credentials.project_id ?? '(不明)'}`)
  console.log(`  private_key_id  : ${credentials.private_key_id ?? '(不明)'}`)
  ok('キーの検証', 'パースできました')

  const auth = new googleAuth.GoogleAuth({
    credentials: normalizedCredentials,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  })
  const iam = iamApi({ version: 'v1', auth })
  const apiKeys = apikeysApi({ version: 'v2', auth })
  const secretManager = new SecretManagerServiceClient({ credentials: normalizedCredentials })
  const projectsClient = new ProjectsClient({ credentials: normalizedCredentials })
  const foldersClient = new FoldersClient({ credentials: normalizedCredentials })
  const organizationsClient = new OrganizationsClient({ credentials: normalizedCredentials })

  console.log('\n=== 認証の診断 ===')

  // トークンを取る前に、鍵そのものが Google 側に存在するかを確認する
  if (credentials.client_email) {
    await diagnoseKeyAgainstGoogle(
      credentials.client_email,
      credentials.private_key_id ?? null,
      normalizedCredentials['private_key'] as string,
    )
  }

  // ローカル時計が数分以上ずれていると JWT が拒否される
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', { method: 'HEAD' })
    const serverDate = res.headers.get('date')
    if (serverDate) {
      const skewSeconds = Math.round((Date.now() - new Date(serverDate).getTime()) / 1000)
      if (Math.abs(skewSeconds) > 60) {
        ng('ローカル時刻', new Error(`Google のサーバー時刻と ${skewSeconds} 秒ずれています`))
      } else {
        ok('ローカル時刻', `Google のサーバー時刻との差 ${skewSeconds} 秒`)
      }
    }
  } catch {
    // 時刻確認は補助情報のため、取得できなくても続行する
  }

  // API を叩く前にアクセストークンの取得だけを試す。
  // ここで失敗する場合、権限や API の有効/無効ではなく鍵そのものの問題
  let hasToken = false
  try {
    const token = await auth.getAccessToken()
    if (!token) throw new Error('アクセストークンが空です')
    hasToken = true
    ok('アクセストークンの取得', `取得できました（先頭 ${token.slice(0, 6)}…）`)
  } catch (err) {
    ng('アクセストークンの取得', err)
    console.log('     → 鍵は読めているが Google が受け付けていない状態です。以下を確認してください:')
    console.log(`     → 1. キー ID ${credentials.private_key_id ?? '(不明)'} が該当サービスアカウントに存在するか（削除されていないか）`)
    console.log('     → 2. サービスアカウントが無効化（disable）されていないか')
    console.log('     → 3. 組織ポリシーでサービスアカウントキーの利用が禁止されていないか')
  }

  // サービスアカウント自身を取得できるかで、トークンが実際に通るかを確認する
  if (hasToken && credentials.project_id && credentials.client_email) {
    try {
      const res = await iam.projects.serviceAccounts.get({
        name: `projects/${credentials.project_id}/serviceAccounts/${credentials.client_email}`,
      })
      ok('サービスアカウント自身の参照', `disabled=${String(res.data.disabled ?? false)}`)
    } catch (err) {
      ng('サービスアカウント自身の参照', err)
    }
  }

  let targetProjects: string[] = []

  if (args.org) {
    console.log(`\n=== 組織 ${args.org} の診断 ===`)

    try {
      const [org] = await organizationsClient.getOrganization({ name: `organizations/${args.org}` })
      ok('organizations.get', `${org.displayName ?? '(表示名なし)'} (state=${String(org.state)})`)
    } catch (err) {
      ng('organizations.get', err)
    }

    // スキャナー本体と同じ呼び出し（組織直下のプロジェクトのみ）
    try {
      const direct: string[] = []
      for await (const project of projectsClient.listProjectsAsync({ parent: `organizations/${args.org}` })) {
        if (project.projectId) direct.push(`${project.projectId}(state=${String(project.state)})`)
      }
      ok('projects.list（組織直下のみ）', `${direct.length} 件 ${direct.join(', ')}`)
    } catch (err) {
      ng('projects.list（組織直下のみ）', err)
    }

    // スキャナー本体と同じ関数で列挙する（フォルダ再帰・ACTIVE フィルタ・深さ上限込み）
    try {
      const projects = await fetchOrganizationProjects(projectsClient, foldersClient, args.org)
      ok('フォルダ再帰列挙（スキャナー本体と同じ）', `ACTIVE プロジェクト ${projects.length} 件`)
      for (const p of projects) {
        console.log(`     - ${p.projectId}${p.displayName ? ` (${p.displayName})` : ''}`)
      }
      targetProjects = projects.map((p) => p.projectId)
    } catch (err) {
      ng('フォルダ再帰列挙（スキャナー本体と同じ）', err)
      console.log('     → スキャナー本体はここで失敗し、スキャンはエラーとして記録されます')
    }

    // 権限ベースで見えるプロジェクト全件（組織スコープ外も含む）
    try {
      const searched: string[] = []
      for await (const project of projectsClient.searchProjectsAsync({})) {
        if (project.projectId) searched.push(project.projectId)
      }
      ok('projects.search（このサービスアカウントから見える全プロジェクト）', `${searched.length} 件 ${searched.join(', ')}`)
      if (targetProjects.length === 0) targetProjects = searched
    } catch (err) {
      ng('projects.search', err)
    }
  }

  if (args.project) {
    targetProjects = [args.project]
  }

  if (targetProjects.length === 0 && credentials.project_id) {
    console.log(
      `\nプロジェクトを列挙できなかったため、キーの所属プロジェクト（${credentials.project_id}）で診断を続けます`,
    )
    targetProjects = [credentials.project_id]
  }

  if (targetProjects.length === 0) {
    console.log('\n診断対象のプロジェクトが 0 件のため、プロジェクト単位の診断はスキップします')
    return
  }

  console.log(`\n=== プロジェクト単位の診断（最大 ${args.maxProjects} 件） ===`)
  for (const projectId of targetProjects.slice(0, args.maxProjects)) {
    await diagnoseProject(projectId, { iam, apiKeys, secretManager })
  }

  if (targetProjects.length > args.maxProjects) {
    console.log(`\n（残り ${targetProjects.length - args.maxProjects} 件は --max-projects で拡張できます）`)
  }
}

main().catch((err) => {
  console.error('診断スクリプトが失敗しました:', err)
  process.exit(1)
})
