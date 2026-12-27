import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { isLeakRepository, isLeakRepositoryHost, normalizeLeakRepository } from '@seiton/shared/leak'
import { usageError } from './errors'

/** 履歴に大きなファイルがあっても読めるよう、既定（1 MiB）より広げる */
const MAX_BUFFER_BYTES = 256 * 1024 * 1024

export class GitError extends Error {}

/**
 * Windows は PATH より先にカレントディレクトリから実行ファイルを探す。
 * 調べるリポジトリに置かれた git.exe を実行しないよう、起動はホームで行い、リポジトリは -C で渡す
 */
export function gitInvocation(cwd: string, args: string[], platform: NodeJS.Platform = process.platform) {
  return { args: ['-C', cwd, ...args], cwd: platform === 'win32' ? homedir() : cwd }
}

/** 引数は配列で渡し、シェルを通さない（ファイル名はレポートから来る） */
function git(cwd: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const invocation = gitInvocation(cwd, args)
    execFile('git', invocation.args, { cwd: invocation.cwd, encoding: 'buffer', maxBuffer: MAX_BUFFER_BYTES }, (err, stdout) => {
      if (!err) return resolve(stdout)
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(usageError('Cannot run git. Install it first.'))
      reject(new GitError(`git ${args[0]} failed`))
    })
  })
}

async function succeeds(command: Promise<unknown>): Promise<boolean> {
  try {
    await command
    return true
  } catch (err) {
    if (err instanceof GitError) return false
    throw err
  }
}

export const isGitRepository = (cwd: string) => succeeds(git(cwd, ['rev-parse', '--git-dir']))

/** 履歴の一部しか持たないクローンか */
export const isShallowClone = async (cwd: string) =>
  (await git(cwd, ['rev-parse', '--is-shallow-repository'])).toString('utf8').trim() === 'true'

export const hasCommit = (cwd: string, commit: string) => succeeds(git(cwd, ['cat-file', '-e', `${commit}^{commit}`]))

/** コミット時点のファイルの内容。読めなければ null */
export async function readFileAt(cwd: string, commit: string, path: string): Promise<string | null> {
  try {
    return (await git(cwd, ['cat-file', 'blob', `${commit}:${path}`])).toString('utf8')
  } catch (err) {
    if (err instanceof GitError) return null
    throw err
  }
}

export type RemoteRepository = {
  /** `owner/repo` */
  repository: string
  /** `github.com` など。分からなければ省く */
  repositoryHost?: string
}

/** origin のリポジトリ。分からなければ null */
export async function originRepository(cwd: string): Promise<RemoteRepository | null> {
  let remote: ParsedRemote | null
  try {
    remote = parseRemote((await git(cwd, ['remote', 'get-url', 'origin'])).toString('utf8').trim())
  } catch (err) {
    if (err instanceof GitError) return null
    throw err
  }
  if (!remote) return null
  const host = remote.isSsh ? canonicalHost(parseSshHostname(await sshConfig(remote.host))) : canonicalHost(remote.host)
  return { repository: remote.repository, ...(host && { repositoryHost: host }) }
}

type ParsedRemote = { repository: string; host: string; isSsh: boolean }

/** リモートの URL からホストと `owner/repo` だけを取り出す。URL に含まれる認証情報やポートは捨てる */
export function parseRemote(remote: string): ParsedRemote | null {
  // scp 形式（git@github.com:owner/repo.git）は URL ではない。1 文字のホストは Windows のドライブ名
  const scp = /^(?:[^/:]*@)?([^/:@]{2,}):(?!\/\/)(.+)$/.exec(remote)
  const url = !scp && URL.canParse(remote) ? new URL(remote) : null
  if (!scp && !url?.host) return null

  const path = scp ? scp[2]! : url!.pathname
  const repository = normalizeLeakRepository(path.replace(/^\/+|\/+$/g, ''))
  if (!isLeakRepository(repository)) return null
  return { repository, host: scp ? scp[1]! : url!.hostname, isSsh: scp !== null || /ssh/.test(url!.protocol) }
}

/** SSH の接続先には ~/.ssh/config の別名を書けるため、実際のホスト名を ssh に聞く。接続はしない */
function sshConfig(host: string): Promise<string> {
  // `-` で始まる値を ssh のオプションとして解釈させない
  if (!/^[\w][\w.-]*$/.test(host)) return Promise.resolve('')
  return new Promise((resolve) => {
    // git と同じ理由で、調べるリポジトリの中では起動しない
    execFile('ssh', ['-G', host], { cwd: homedir(), encoding: 'utf8', timeout: 5000 }, (err, stdout) =>
      resolve(err ? '' : stdout),
    )
  })
}

export const parseSshHostname = (config: string): string => /^hostname (\S+)$/m.exec(config)?.[1] ?? ''

/** 443 番ポートで SSH を受け付けるための別のホスト名を、リポジトリの URL のホストに揃える */
const SSH_OVER_HTTPS_HOSTS = new Map([
  ['ssh.github.com', 'github.com'],
  ['altssh.gitlab.com', 'gitlab.com'],
])

/** ホスト名として使えなければ undefined */
export function canonicalHost(value: string): string | undefined {
  const host = value.toLowerCase()
  return isLeakRepositoryHost(host) ? (SSH_OVER_HTTPS_HOSTS.get(host) ?? host) : undefined
}
