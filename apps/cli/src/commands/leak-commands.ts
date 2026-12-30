import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  isLeakRepository,
  LEAK_IMPORT_MAX_FINDINGS,
  normalizeLeakRepository,
  type LeakFindingInput,
  type LeakSource,
} from '@seiton/shared/leak'
import type { CliContext } from '../context'
import { CliError, EXIT_CODES, usageError } from '../errors'
import { isGitRepository, isShallowClone, originRepository } from '../git'
import { parseGitleaksReport, resolveGitleaksFindings } from '../gitleaks'
import type { ResolvedReport } from '../leak-report'
import { toSafeJson } from '../output'
import { parseTrufflehogReport, resolveTrufflehogFindings } from '../trufflehog'
import type { CommandDefinition, LocalValues } from './definition'

const IMPORT_PATH = '/api/leaks/import'

type ImportResponse = {
  created: number
  updated: number
  /** 取り込み専用のトークンでは空になる */
  keys: { identifier: string; inInventory: boolean }[]
}

export const LEAK_COMMANDS: readonly CommandDefinition[] = [
  {
    name: ['leak', 'import'],
    description:
      'Import leaked AWS access keys and Google Cloud service account keys from a gitleaks or TruffleHog JSON report. ' +
      'Run it in the scanned repository. Only key IDs and their places are sent, never the keys. Pass - to read the report from stdin',
    args: ['report'],
    method: 'POST',
    path: IMPORT_PATH,
    options: [
      {
        flags: '--repository <owner/repo>',
        description: 'name of the scanned repository (default: taken from the git remote "origin")',
        local: 'repository',
        parse: (value) => {
          const repository = normalizeLeakRepository(value)
          if (!isLeakRepository(repository)) throw usageError('--repository must look like owner/repo.')
          return repository
        },
      },
    ],
    execute: importLeaks,
    cliOnly: true,
  },
]

async function importLeaks(ctx: CliContext, params: Record<string, string>, local: LocalValues): Promise<void> {
  const cwd = ctx.deps.cwd()
  const { source, resolve } = await readReport(ctx, cwd, params['report'] ?? '')
  if (!(await isGitRepository(cwd))) throw usageError('Run this command in the git repository that was scanned.')

  const { findings: found, skipped, unsupportedRules } = await resolve(cwd)
  let findings: LeakFindingInput[] = []
  if (found.length > 0) {
    const override = local['repository'] as string | undefined
    const origin = override ? { repository: override } : await originRepository(cwd)
    if (!origin) throw usageError('Cannot tell the repository name from the git remote "origin". Pass --repository.')
    findings = found.map((finding) => ({ ...finding, ...origin }))
  }

  if (ctx.dryRun) {
    ctx.deps.stdout(
      toSafeJson({ method: 'POST', path: IMPORT_PATH, body: { source, findings }, skipped, unsupportedRules }, 2),
    )
  } else {
    ctx.print({ ...(await send(ctx, source, findings)), skipped, unsupportedRules })
  }

  const unread = skipped.filter(({ reason }) => reason === 'commit_not_found' || reason === 'file_not_readable').length
  if (unread > 0) {
    throw new CliError(
      'INCOMPLETE',
      `${unread} finding(s) could not be read from this clone. Run this command in the scanned repository, with the full history (git fetch --unshallow).`,
      EXIT_CODES.FAILURE,
    )
  }
  // スキャナも同じクローンを調べるため、履歴にない漏洩はレポートにも出てこない
  if (await isShallowClone(cwd)) {
    throw new CliError(
      'INCOMPLETE',
      'This is a shallow clone, so most of the history was not scanned. Fetch the full history (git fetch --unshallow), then run the scanner and this command again.',
      EXIT_CODES.FAILURE,
    )
  }
}

type ParsedReport = { source: LeakSource; resolve: (cwd: string) => Promise<ResolvedReport> }

/** gitleaks は 1 つの配列、TruffleHog は 1 行に 1 件のオブジェクトを出力する */
function parseReport(text: string): ParsedReport {
  if (text.trimStart().startsWith('[')) {
    const report = parseGitleaksReport(text)
    return { source: 'gitleaks', resolve: (cwd) => resolveGitleaksFindings(cwd, report) }
  }
  const report = parseTrufflehogReport(text)
  return { source: 'trufflehog', resolve: (cwd) => resolveTrufflehogFindings(cwd, report) }
}

async function readReport(ctx: CliContext, cwd: string, file: string): Promise<ParsedReport> {
  if (file === '-') {
    const text = await ctx.deps.readStdin()
    // TruffleHog は何も見つからなければ何も出力しない。失敗したときも同じになるため、気づけるようにする
    if (text.trim() === '') ctx.warn('The report is empty. If the scanner failed, fix it and run this command again.')
    return parseReport(text)
  }
  let text: string
  try {
    text = await readFile(path.resolve(cwd, file), 'utf8')
  } catch (err) {
    throw usageError(`Cannot read the report (${(err as NodeJS.ErrnoException).code ?? 'unknown error'}).`)
  }
  // 途中で失敗した gitleaks のレポートを、漏洩なしとして扱わない
  if (text.trim() === '') throw usageError('The report is empty. Check that the scanner succeeded. Pipe trufflehog into this command with -.')
  return parseReport(text)
}

async function send(ctx: CliContext, source: LeakSource, findings: LeakFindingInput[]) {
  const total = { created: 0, updated: 0 }
  const keys = new Map<string, boolean>()
  if (findings.length > 0) {
    const client = await ctx.authenticatedClient()
    for (let i = 0; i < findings.length; i += LEAK_IMPORT_MAX_FINDINGS) {
      const body = { source, findings: findings.slice(i, i + LEAK_IMPORT_MAX_FINDINGS) }
      const response = (await client.request(IMPORT_PATH, { method: 'POST', body })) as ImportResponse
      total.created += response.created
      total.updated += response.updated
      for (const { identifier, inInventory } of response.keys) keys.set(identifier, inInventory)
    }
  }
  // 台帳にあるかどうかを教えてもらえないときに、0 件と誤解させない
  if (findings.length > 0 && keys.size === 0) return total
  const inInventory = [...keys.values()].filter(Boolean).length
  return { ...total, keys: { inInventory, notInInventory: keys.size - inInventory } }
}
