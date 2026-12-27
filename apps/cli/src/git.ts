import { execFile } from 'node:child_process'
import { isLeakRepository } from '@seiton/shared/leak'
import { usageError } from './errors'

/** 履歴に大きなファイルがあっても読めるよう、既定（1 MiB）より広げる */
const MAX_BUFFER_BYTES = 256 * 1024 * 1024

export class GitError extends Error {}

/** 引数は配列で渡し、シェルを通さない（ファイル名はレポートから来る） */
function git(cwd: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, encoding: 'buffer', maxBuffer: MAX_BUFFER_BYTES }, (err, stdout) => {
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

/** origin の `owner/repo`。分からなければ null */
export async function originRepository(cwd: string): Promise<string | null> {
  try {
    return parseRepository((await git(cwd, ['remote', 'get-url', 'origin'])).toString('utf8').trim())
  } catch (err) {
    if (err instanceof GitError) return null
    throw err
  }
}

/** リモートの URL から `owner/repo` だけを取り出す。URL に含まれる認証情報やホストは捨てる */
export function parseRepository(remote: string): string | null {
  // scp 形式（git@github.com:owner/repo.git）は URL ではない
  const scp = /^[^/:]+:(?!\/\/)(.+)$/.exec(remote)
  let path: string
  if (scp) path = scp[1]!
  else if (URL.canParse(remote) && new URL(remote).host) path = new URL(remote).pathname
  else return null

  const repository = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')
  return isLeakRepository(repository) ? repository : null
}
