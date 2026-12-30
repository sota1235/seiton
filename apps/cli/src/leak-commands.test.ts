import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonicalHost, gitInvocation, parseRemote, parseSshHostname } from './git'
import { createTestCli, jsonResponse, loggedInEnv } from './test-helpers'

// リポジトリのシークレットスキャンに掛からないよう、キーの形の文字列は組み立てて作る
const AWS_ID = ['AKIA', 'ABCDEFGH', '23456723'].join('')
const TEMPORARY_ID = AWS_ID.replace('AKIA', 'ASIA')
const GCP_ID = 'a1b2'.repeat(10)
const PEM = ['-----BEGIN PRIVATE', ' KEY-----\nSECRETVALUE\n-----END PRIVATE', ' KEY-----\n'].join('')
const SERVICE_ACCOUNT = { type: 'service_account', private_key_id: GCP_ID, private_key: PEM, client_email: 'a@example.com' }

type Finding = { RuleID: string; File: string; StartLine: number; EndLine: number; Commit: string }

/** 実際の Git リポジトリの中で動く CLI */
function setup(files: Record<string, string>, remote = 'https://user:hunter2@github.com/Owner/repo.git') {
  const cli = createTestCli(loggedInEnv)
  const cwd = path.join(cli.configDir, 'repo')
  mkdirSync(cwd)
  cli.deps.cwd = () => cwd
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  git('init', '-q')
  if (remote) git('remote', 'add', 'origin', remote)
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(cwd, name), content)
  git('add', '-A')
  git('commit', '-q', '-m', 'add')
  const commit = git('rev-parse', 'HEAD')
  // 履歴にだけ残っている状態にする
  git('rm', '-q', '-r', '.')
  git('commit', '-q', '-m', 'remove')
  mkdirSync(cwd, { recursive: true })

  const finding = (RuleID: string, File: string, StartLine: number, over: Partial<Finding> = {}) => ({
    RuleID, File, StartLine, EndLine: StartLine, Commit: commit, Secret: 'SECRETVALUE', Match: 'SECRETVALUE', ...over,
  })
  cli.fetchMock.mockImplementation(async (_url, init) => {
    const { findings } = JSON.parse(init!.body as string) as { findings: { identifier: string }[] }
    return jsonResponse({
      created: findings.length,
      updated: 0,
      keys: findings.map(({ identifier }) => ({ identifier, inInventory: identifier === AWS_ID })),
    })
  })
  return {
    ...cli,
    commit,
    finding,
    importReport: (report: unknown, ...args: string[]) => {
      writeFileSync(path.join(cwd, 'report.json'), typeof report === 'string' ? report : JSON.stringify(report))
      return cli.run('leak', 'import', 'report.json', ...args)
    },
  }
}

describe('seiton leak import', () => {
  it('履歴から ID を取り出し、ID と場所だけを送る', async () => {
    const cli = setup({ '設定.env': `A=1\nKEY=${AWS_ID}\n`, 'sa.json': JSON.stringify(SERVICE_ACCOUNT, null, 2) })
    const result = await cli.importReport([
      cli.finding('aws-access-token', '設定.env', 2),
      cli.finding('private-key', 'sa.json', 4),
      cli.finding('generic-api-key', '設定.env', 1),
    ])

    expect(result.exitCode, result.stderr).toBe(0)
    const common = { repository: 'owner/repo', repositoryHost: 'github.com', commitSha: cli.commit }
    expect(cli.request()).toMatchObject({ method: 'POST', url: 'https://seiton.example.com/api/leaks/import' })
    expect(cli.request().body).toEqual({
      source: 'gitleaks',
      findings: [
        { ...common, kind: 'aws_access_key', identifier: AWS_ID, path: '設定.env', line: 2 },
        { ...common, kind: 'gcp_service_account_key', identifier: GCP_ID, path: 'sa.json', line: 4 },
      ],
    })
    expect(JSON.parse(result.stdout)).toEqual({
      created: 2,
      updated: 0,
      keys: { inInventory: 1, notInInventory: 1 },
      skipped: [],
      unsupportedRules: { 'generic-api-key': 1 },
    })
  })

  it('--dry-run は送信せず、値やリモートの認証情報を出さない', async () => {
    const cli = setup({ 'sa.json': JSON.stringify(SERVICE_ACCOUNT) })
    const result = await cli.importReport([cli.finding('private-key', 'sa.json', 1)], '--dry-run')

    expect(result.exitCode, result.stderr).toBe(0)
    expect(cli.fetchMock).not.toHaveBeenCalled()
    expect(JSON.parse(result.stdout).body.findings).toMatchObject([{ identifier: GCP_ID, repository: 'owner/repo' }])
    expect(result.stdout).not.toMatch(/SECRETVALUE|hunter2/)
  })

  it('文字列として埋め込まれたサービスアカウントキーも読み取る', async () => {
    const cli = setup({ 'state.json': JSON.stringify({ key: JSON.stringify(SERVICE_ACCOUNT) }) })
    await cli.importReport([cli.finding('private-key', 'state.json', 1)])
    expect(cli.request().body).toMatchObject({ findings: [{ identifier: GCP_ID }] })
  })

  it('base64 の中や、秘密鍵の後ろにある ID も読み取る', async () => {
    const base64 = (text: string) => Buffer.from(text).toString('base64')
    const longPem = PEM.replace('SECRETVALUE', Array(26).fill('SECRETVALUE').join('\n'))
    const cli = setup({
      'secret.yaml': `data:\n  key: ${base64(JSON.stringify(SERVICE_ACCOUNT, null, 2))}\n  aws: ${base64(base64(`id=${AWS_ID}`))}\n`,
      'key.yaml': `private_key: |\n${longPem}private_key_id: ${GCP_ID}\n`,
    })
    const result = await cli.importReport([
      cli.finding('private-key', 'secret.yaml', 2),
      cli.finding('aws-access-token', 'secret.yaml', 3),
      cli.finding('private-key', 'key.yaml', 2, { EndLine: 29 }),
    ])

    expect(result.exitCode, result.stderr).toBe(0)
    expect(cli.request().body).toMatchObject({
      findings: [
        { identifier: GCP_ID, path: 'secret.yaml', line: 2 },
        { identifier: AWS_ID, path: 'secret.yaml', line: 3 },
        { identifier: GCP_ID, path: 'key.yaml', line: 2 },
      ],
    })
    expect(result.stdout).not.toContain('SECRETVALUE')
  })

  it('行番号のない、ファイル名だけのルールが混ざっていても取り込める', async () => {
    const cli = setup({ a: AWS_ID, 'cert.p12': 'x' })
    const result = await cli.importReport([
      cli.finding('pkcs12-file', 'cert.p12', 0),
      cli.finding('aws-access-token', 'a', 1),
    ])
    expect(result.exitCode, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({ created: 1, unsupportedRules: { 'pkcs12-file': 1 } })
  })

  it('浅いクローンでは、レポートの分を送ったうえで失敗として終了する', async () => {
    const cli = setup({ a: AWS_ID })
    writeFileSync(path.join(cli.deps.cwd(), '.git', 'shallow'), `${cli.commit}\n`)
    const result = await cli.importReport([cli.finding('aws-access-token', 'a', 1)])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: 'INCOMPLETE', message: expect.stringContaining('shallow') })
    expect(cli.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ID が分からないものは送らず、理由と場所を出す', async () => {
    const far = JSON.stringify(SERVICE_ACCOUNT, null, 2) + '\n'.repeat(20) + PEM
    const cli = setup({ 'key.pem': PEM, tmp: `T=${TEMPORARY_ID}`, far })
    const result = await cli.importReport([
      cli.finding('private-key', 'key.pem', 1),
      cli.finding('aws-access-token', 'tmp', 1),
      cli.finding('private-key', 'far', far.slice(0, far.lastIndexOf('-----BEGIN')).split('\n').length),
    ])

    expect(result.exitCode, result.stderr).toBe(0)
    expect(cli.fetchMock).not.toHaveBeenCalled()
    expect(JSON.parse(result.stdout).skipped).toMatchObject([
      { reason: 'no_key_id', path: 'key.pem', line: 1 },
      { reason: 'temporary_credential', path: 'tmp' },
      { reason: 'no_key_id', path: 'far' },
    ])
  })

  it('手元にないコミットがあれば、読めた分を送ったうえで失敗として終了する', async () => {
    const cli = setup({ a: AWS_ID })
    const result = await cli.importReport([
      cli.finding('aws-access-token', 'a', 1),
      cli.finding('aws-access-token', 'a', 1, { Commit: 'f'.repeat(40) }),
      cli.finding('aws-access-token', 'missing', 1),
    ])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: 'INCOMPLETE', message: expect.stringMatching(/^2 finding/) })
    expect(cli.request().body).toMatchObject({ findings: [{ path: 'a' }] })
  })

  it('500 件ごとに分けて送り、キーを重複して数えない', async () => {
    const names = Array.from({ length: 501 }, (_, i) => `f${i}`)
    const cli = setup(Object.fromEntries(names.map((name) => [name, AWS_ID])))
    const result = await cli.importReport(names.map((name) => cli.finding('aws-access-token', name, 1)))

    expect(cli.fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(result.stdout)).toMatchObject({ created: 501, keys: { inInventory: 1, notInInventory: 0 } })
  }, 30_000)

  it('取り込み専用のトークンでは、台帳にあるかどうかを出さない', async () => {
    const cli = setup({ a: AWS_ID })
    cli.fetchMock.mockImplementation(async () => jsonResponse({ created: 1, updated: 0, keys: [] }))
    const result = await cli.importReport([cli.finding('aws-access-token', 'a', 1)])

    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({ created: 1, updated: 0, skipped: [], unsupportedRules: {} })
  })

  it('漏洩が無ければ、何も送らず成功する', async () => {
    const cli = setup({ a: 'a' }, '')
    expect((await cli.importReport([])).exitCode).toBe(0)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it.each<[string, unknown, RegExp]>([
    ['JSON でない', 'SECRETVALUE', /not valid JSON/],
    ['空の', '\n', /report is empty/],
    ['別の形式', [{ Raw: 'SECRETVALUE' }], /not a gitleaks JSON report/],
    ['gitleaks dir の結果', [{ RuleID: 'private-key', File: 'a', StartLine: 1, EndLine: 1, Commit: '' }], /gitleaks git/],
    ['オプションに見えるコミット', [{ RuleID: 'private-key', File: 'a', StartLine: 1, EndLine: 1, Commit: '--help' }], /gitleaks git/],
  ])('%sレポートは、中身を出さずに拒否する', async (_name, report, message) => {
    const result = await setup({ a: 'a' }).importReport(report)
    expect(result.exitCode).toBe(2)
    expect(result.stderr).toMatch(message)
    expect(result.stderr).not.toContain('SECRETVALUE')
  })

  describe('TruffleHog', () => {
    const jsonLines = (...findings: unknown[]) => findings.map((finding) => `${JSON.stringify(finding)}\n`).join('')
    const trufflehog = (commit: string, DetectorName: string, place: { file?: string; line?: number; commit?: string }, over = {}) => ({
      SourceMetadata: { Data: { Git: { commit, repository: 'file:///repo', email: 'a <a@example.com>', ...place } } },
      DetectorName, Verified: false, Raw: 'SECRETVALUE', RawV2: 'SECRETVALUE', Redacted: '', ExtraData: null,
      SecretParts: { key: 'SECRETVALUE' }, ...over,
    })

    it('値の項目を使わずに、ID と場所を送る', async () => {
      const cli = setup({ a: 'a' })
      const aws = trufflehog(cli.commit, 'AWS', { file: '設定.env', line: 2 }, { Redacted: AWS_ID })
      const result = await cli.importReport(
        jsonLines(
          aws,
          aws,
          trufflehog(cli.commit, 'GCP', { file: 'sa.json' }, { Redacted: 'a@example.com', ExtraData: { private_key_id: GCP_ID } }),
          trufflehog(cli.commit, 'Github', { file: 'a', line: 1 }),
        ),
      )

      expect(result.exitCode, result.stderr).toBe(0)
      const common = { repository: 'owner/repo', repositoryHost: 'github.com', commitSha: cli.commit }
      expect(cli.request().body).toEqual({
        source: 'trufflehog',
        findings: [
          { ...common, kind: 'aws_access_key', identifier: AWS_ID, path: '設定.env', line: 2 },
          { ...common, kind: 'gcp_service_account_key', identifier: GCP_ID, path: 'sa.json', line: 1 },
        ],
      })
      expect(JSON.parse(result.stdout)).toMatchObject({ created: 2, skipped: [], unsupportedRules: { Github: 1 } })
    })

    it('送れないものは、理由と場所だけを出す', async () => {
      const cli = setup({ a: 'a' })
      const result = await cli.importReport(
        jsonLines(
          trufflehog(cli.commit, 'AWSSessionKey', { file: 'tmp', line: 1 }, { Redacted: TEMPORARY_ID }),
          trufflehog(cli.commit, 'GCP', { file: 'old.json', line: 5 }, { Redacted: 'a@example.com', ExtraData: { project: 'p' } }),
          trufflehog(cli.commit, 'AWS', {}, { Redacted: AWS_ID }),
          trufflehog('Staged', 'AWS', { file: 'new.env', line: 1 }, { Redacted: AWS_ID }),
        ),
      )

      expect(result.exitCode, result.stderr).toBe(0)
      expect(cli.fetchMock).not.toHaveBeenCalled()
      expect(JSON.parse(result.stdout).skipped).toMatchObject([
        { reason: 'temporary_credential', rule: 'AWSSessionKey', path: 'tmp' },
        { reason: 'no_key_id', rule: 'GCP', path: 'old.json', line: 5 },
        { reason: 'not_in_file', rule: 'AWS', path: '' },
        { reason: 'not_committed', rule: 'AWS', path: 'new.env' },
      ])
      expect(result.stdout).not.toContain('SECRETVALUE')
    })

    it('別のリポジトリのレポートは送らず、失敗として終了する', async () => {
      const cli = setup({ a: 'a' })
      const result = await cli.importReport(jsonLines(trufflehog('f'.repeat(40), 'AWS', { file: 'a', line: 1 }, { Redacted: AWS_ID })))
      expect(result.exitCode).toBe(1)
      expect(cli.fetchMock).not.toHaveBeenCalled()
      expect(JSON.parse(result.stdout).skipped).toMatchObject([{ reason: 'commit_not_found' }])
    })

    it('標準入力が空なら漏洩なしとして扱い、スキャナの失敗でないか注意を促す', async () => {
      const cli = setup({ a: 'a' })
      cli.deps.readStdin = async () => ''
      const result = await cli.run('leak', 'import', '-')
      expect(result.exitCode).toBe(0)
      expect(result.stderr).toContain('The report is empty')
      expect(cli.fetchMock).not.toHaveBeenCalled()
    })

    it.each<[string, unknown, RegExp]>([
      ['ログが混ざった', { level: 'info-0', msg: 'SECRETVALUE' }, /only its standard output/],
      ['コミットのない', trufflehog('--help', 'AWS', { file: 'a' }), /trufflehog git/],
      ['filesystem の', { ...trufflehog('', 'AWS', {}), SourceMetadata: { Data: { Filesystem: { file: 'a' } } } }, /trufflehog git/],
    ])('%sレポートは、中身を出さずに拒否する', async (_name, line, message) => {
      const result = await setup({ a: 'a' }).importReport(jsonLines(line))
      expect(result.exitCode).toBe(2)
      expect(result.stderr).toMatch(message)
      expect(result.stderr).not.toContain('SECRETVALUE')
    })
  })

  it('リポジトリ名が分からなければ --repository を求める', async () => {
    const cli = setup({ a: AWS_ID }, '')
    const report = [cli.finding('aws-access-token', 'a', 1)]
    expect((await cli.importReport(report)).stderr).toContain('--repository')

    expect((await cli.importReport(report, '--repository', 'My-Org/app.git')).exitCode).toBe(0)
    expect(cli.request().body).toMatchObject({ findings: [{ repository: 'my-org/app' }] })
  })
})

describe('parseRemote', () => {
  it.each([
    ['https://github.com/owner/repo.git', 'github.com', false, 'owner/repo'],
    ['https://user:token@GitHub.com/owner/repo', 'github.com', false, 'owner/repo'],
    ['git@github.com:owner/repo.git', 'github.com', true, 'owner/repo'],
    ['github-work:owner/repo.git', 'github-work', true, 'owner/repo'],
    ['ssh://git@github.com:22/owner/repo.git', 'github.com', true, 'owner/repo'],
    ['https://gitlab.com/group/sub/repo.git/', 'gitlab.com', false, 'group/sub/repo'],
  ])('%s', (remote, host, isSsh, repository) => {
    expect(parseRemote(remote)).toEqual({ repository, host, isSsh })
  })

  it.each([
    '/srv/git/repo.git',
    'C:/Users/alice/repo',
    'C:\\Users\\alice\\repo',
    'file:///srv/git/repo.git',
    'https://github.com/',
  ])('%s はリモートのリポジトリとして扱わない', (remote) => {
    expect(parseRemote(remote)).toBeNull()
  })
})

it('SSH の別名は実際のホスト名に直し、使えない値は送らない', () => {
  expect(parseSshHostname('user git\nhostname github.com\nport 22\n')).toBe('github.com')
  expect(parseSshHostname('')).toBe('')
  expect(canonicalHost('ssh.GitHub.com')).toBe('github.com')
  expect(canonicalHost('')).toBeUndefined()
  expect(canonicalHost('my_alias')).toBeUndefined()
})

it('Windows では、調べるリポジトリに置かれた git.exe を実行しない', () => {
  expect(gitInvocation('C:/repo', ['status'], 'win32')).toEqual({ args: ['-C', 'C:/repo', 'status'], cwd: homedir() })
})
