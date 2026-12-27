import type { Command } from 'commander'
import { CliContext, type CliDeps } from '../context'
import { usageError } from '../errors'
import { createMcpServerFactory } from '../mcp'

export function registerMcpCommand(program: Command, deps: CliDeps): void {
  program
    .command('mcp')
    .description('Run an MCP server on stdio, so that AI agents can use these commands as tools')
    .action(async (_options, command: Command) => {
      // 確認だけのつもりで起動したのに、実際に書き込まれることがないようにする
      if (command.optsWithGlobals()['dryRun']) throw usageError('--dry-run is not supported by mcp.')
      const createContext = () => CliContext.create(deps, command)
      const createServer = await createMcpServerFactory(await createContext(), createContext)
      const { serveStdio } = await import('@modelcontextprotocol/server/stdio')
      // 標準入力が閉じられると、待つものがなくなってプロセスが終わる
      serveStdio(createServer, { onerror: (err) => deps.stderr(`warning: ${err.message}`) })
    })
}
