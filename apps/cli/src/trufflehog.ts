import { isLeakIdentifier, type LeakKeyKind } from '@seiton/shared/leak'
import { z } from 'zod'
import { usageError } from './errors'
import { hasCommit } from './git'
import { isCommitHash, ReportCollector, type ExtractedKey, type ResolvedReport, type SkipReason } from './leak-report'

/**
 * TruffleHog の JSON（1 行に 1 件）から、漏洩したキーの ID と場所を取り出す（docs/specs/spec-leak-matching.md §2）。
 * ID は値と別の項目に入っているため、値の項目（Raw / RawV2 / SecretParts）は読まない
 */

/** `trufflehog git` は、git add しただけの変更も調べ、コミットの代わりにこの値を入れる */
const STAGED = 'Staged'

const findingSchema = z.object({
  DetectorName: z.string(),
  Redacted: z.string(),
  ExtraData: z.record(z.string(), z.string()).nullish(),
  SourceMetadata: z.object({
    Data: z.object({
      // 空の値は項目ごと省かれる。コミットメッセージで見つかったものには file も line もない
      Git: z.object({ commit: z.string().default(''), file: z.string().default(''), line: z.number().int().positive().default(1) }).optional(),
    }),
  }),
})

export type TrufflehogFinding = { detector: string; redacted: string; privateKeyId: string; path: string; line: number; commit: string }

export function parseTrufflehogReport(text: string): TrufflehogFinding[] {
  return text.split('\n').filter((line) => line.trim() !== '').map(parseLine)
}

function parseLine(line: string): TrufflehogFinding {
  let json: unknown
  try {
    json = JSON.parse(line)
  } catch {
    // JSON.parse のメッセージには入力の一部（キーの値かもしれない）が入るため、出さない
    throw usageError('The report is not valid JSON. Run gitleaks with --report-format json, or trufflehog with --json.')
  }
  const finding = findingSchema.safeParse(json)
  if (!finding.success) {
    throw usageError('This is not a TruffleHog JSON report. Run trufflehog with --json, and pass only its standard output.')
  }
  const { DetectorName, Redacted, ExtraData, SourceMetadata } = finding.data
  const git = SourceMetadata.Data.Git
  if (!git || (git.commit !== STAGED && !isCommitHash(git.commit))) {
    throw usageError('The report has findings without a commit. Use `trufflehog git file://.`.')
  }
  return {
    detector: DetectorName,
    redacted: Redacted,
    privateKeyId: ExtraData?.['private_key_id'] ?? '',
    path: git.file,
    line: git.line,
    commit: git.commit,
  }
}

const EXTRACTORS: Record<string, (finding: TrufflehogFinding) => ExtractedKey[] | SkipReason> = {
  AWS: ({ redacted }) => keyId('aws_access_key', redacted),
  AWSSessionKey: () => 'temporary_credential',
  GCP: ({ privateKeyId }) => keyId('gcp_service_account_key', privateKeyId),
}

const keyId = (kind: LeakKeyKind, identifier: string) =>
  isLeakIdentifier(kind, identifier) ? [{ kind, identifier }] : 'no_key_id'

export async function resolveTrufflehogFindings(cwd: string, report: TrufflehogFinding[]): Promise<ResolvedReport> {
  const collector = new ReportCollector()
  const commits = new Map<string, boolean>()
  for (const finding of report) {
    const { detector, path, commit } = finding
    if (!Object.hasOwn(EXTRACTORS, detector)) {
      collector.addUnsupported(detector)
      continue
    }
    if (commit === STAGED) {
      collector.add(detector, finding, 'not_committed')
      continue
    }
    // 別のリポジトリのレポートを、このリポジトリの漏洩として送らないために確かめる
    if (!commits.has(commit)) commits.set(commit, await hasCommit(cwd, commit))
    const extracted = !commits.get(commit) ? 'commit_not_found' : path === '' ? 'not_in_file' : EXTRACTORS[detector]!(finding)
    collector.add(detector, finding, extracted)
  }
  return collector.result
}
