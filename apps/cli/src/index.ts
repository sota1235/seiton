import { text } from 'node:stream/consumers'
import { openBrowser } from './browser-login'
import type { CliDeps } from './context'
import { usageError } from './errors'
import { run } from './program'
import { gcloudAccessToken } from './proxy-auth'
import { fileStore, keyringStore } from './token-store'

// `seiton ... | head` のように読み手が先に終わっても、エラーにしない
process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE') process.exit(0)
  throw err
})

const stderr = (message: string) => {
  process.stderr.write(`${message}\n`)
}

const deps: CliDeps = {
  env: process.env,
  isTTY: process.stdout.isTTY === true,
  stdout: (message) => {
    process.stdout.write(`${message}\n`)
  },
  stderr,
  readStdin: async () => {
    if (process.stdin.isTTY) {
      throw usageError('Pipe the token to stdin, for example: seiton auth login --with-token < token.txt')
    }
    return text(process.stdin)
  },
  openBrowser,
  fetch,
  gcloudAccessToken,
  stores: {
    keyring: keyringStore(),
    file: fileStore(process.env, (message) => stderr(`warning: ${message}`)),
  },
}

process.exitCode = await run(process.argv.slice(2), deps)
