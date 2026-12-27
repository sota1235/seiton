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
  /** `github.com` など。ホスト名として使えなければ省く */
  repositoryHost?: string
}

/** origin のリポジトリ。分からなければ null */
export async function originRepository(cwd: string): Promise<RemoteRepository | null> {
  try {
    return parseRepository((await git(cwd, ['remote', 'get-url', 'origin'])).toString('utf8').trim())
  } catch (err) {
    if (err instanceof GitError) return null
    throw err
  }
}

/** リモートの URL からホストと `owner/repo` だけを取り出す。URL に含まれる認証情報やポートは捨てる */
export function parseRepository(remote: string): RemoteRepository | null {
  // scp 形式（git@github.com:owner/repo.git）は URL ではない。1 文字のホストは Windows のドライブ名
  const scp = /^(?:[^/:]*@)?([^/:@]{2,}):(?!\/\/)(.+)$/.exec(remote)
  let host: string
  let path: string
  if (scp) {
    host = scp[1]!
    path = scp[2]!
  } else if (URL.canParse(remote) && new URL(remote).host) {
    const url = new URL(remote)
    host = url.hostname
    path = url.pathname
  } else return null

  const repository = normalizeLeakRepository(path.replace(/^\/+|\/+$/g, ''))
  if (!isLeakRepository(repository)) return null
  host = host.toLowerCase()
  return { repository, ...(isLeakRepositoryHost(host) && { repositoryHost: host }) }
}
