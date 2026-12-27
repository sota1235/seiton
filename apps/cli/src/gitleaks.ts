import { isLeakIdentifier, type LeakFindingInput } from '@seiton/shared/leak'
import { z } from 'zod'
import { usageError } from './errors'
import { hasCommit, readFileAt } from './git'

/**
 * gitleaks のレポートから、漏洩したキーの ID と場所を取り出す（docs/specs/spec-leak-matching.md §2）。
 * レポートの値（Secret / Match）は読まず、コミット時点のファイルから公開の識別子だけを探す
 */

const reportSchema = z.array(
  z.object({
    RuleID: z.string(),
    File: z.string().min(1),
    // ファイル名だけで判定するルールでは 0 になる
    StartLine: z.number().int().nonnegative(),
    EndLine: z.number().int().nonnegative(),
    Commit: z.string(),
  }),
)
export type GitleaksFinding = z.infer<typeof reportSchema>[number]

type SkipReason =
  /** コミットが手元にない（浅いクローンなど） */
  | 'commit_not_found'
  /** コミットはあるが、ファイルを読めない */
  | 'file_not_readable'
  /** 短時間で失効する AWS の一時的な認証情報（ASIA） */
  | 'temporary_credential'
  /** キーの ID が見つからない */
  | 'no_key_id'

export type SkippedFinding = { reason: SkipReason; rule: string; path: string; line: number; commit: string }

export type ResolvedReport = {
  findings: Omit<LeakFindingInput, 'repository'>[]
  skipped: SkippedFinding[]
  /** 対象外のルールで見つかった件数 */
  unsupportedRules: Record<string, number>
}

export function parseGitleaksReport(text: string): GitleaksFinding[] {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    // JSON.parse のメッセージには入力の一部（キーの値かもしれない）が入るため、出さない
    throw usageError('The report is not valid JSON. Run gitleaks with --report-format json.')
  }
  const report = reportSchema.safeParse(json)
  if (!report.success) {
    throw usageError('This is not a gitleaks JSON report. Run gitleaks with --report-format json.')
  }
  if (report.data.some(({ Commit }) => !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(Commit))) {
    throw usageError('The report has findings without a commit. Use `gitleaks git`, not `gitleaks dir`.')
  }
  return report.data
}

type Extracted = Pick<LeakFindingInput, 'kind' | 'identifier'>[] | SkipReason
type Extractor = (lines: string[], finding: GitleaksFinding) => Extracted

const EXTRACTORS: Record<string, Extractor> = {
  'aws-access-token': (lines, finding) => {
    const texts = withDecoded(reportedText(lines, finding))
    for (const text of texts) {
      const ids = text.match(/(?<![A-Za-z0-9])AKIA[A-Z0-9]{16}(?![A-Za-z0-9])/g)
      if (ids) return ids.map((identifier) => ({ kind: 'aws_access_key', identifier }))
    }
    return texts.some((text) => /(?<![A-Za-z0-9])ASIA[A-Z0-9]{16}(?![A-Za-z0-9])/.test(text))
      ? 'temporary_credential'
      : 'no_key_id'
  },
  'private-key': (lines, finding) => {
    let ids = nearestPrivateKeyIds(lines, finding.StartLine - 1, finding.EndLine - 1)
    if (ids.length === 0) {
      const [, ...decoded] = withDecoded(reportedText(lines, finding))
      ids = decoded.flatMap(privateKeyIds)
    }
    return ids.length > 0 ? ids.map((identifier) => ({ kind: 'gcp_service_account_key', identifier })) : 'no_key_id'
  },
}

const reportedText = (lines: string[], { StartLine, EndLine }: GitleaksFinding) =>
  lines.slice(Math.max(StartLine - 1, 0), EndLine).join('\n')

/** gitleaks が base64 を展開して調べる深さの既定値 */
const MAX_DECODE_DEPTH = 5

/** 元の文字列と、その中の base64 を展開したもの。gitleaks は Kubernetes の Secret のような base64 の中も検出する */
function withDecoded(text: string, depth = MAX_DECODE_DEPTH): string[] {
  if (depth === 0) return [text]
  const encoded = text.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) ?? []
  return [text, ...encoded.flatMap((part) => withDecoded(Buffer.from(part, 'base64').toString('utf8'), depth - 1))]
}

/** サービスアカウントキーの JSON は 13 行ほど。離れた場所にある別のキーの ID を拾わないよう、近くだけを見る */
const PRIVATE_KEY_ID_MAX_DISTANCE = 10

/** 秘密鍵（startLine〜endLine）に最も近い行の `private_key_id` */
function nearestPrivateKeyIds(lines: string[], startLine: number, endLine: number): string[] {
  for (let distance = 0; distance <= PRIVATE_KEY_ID_MAX_DISTANCE; distance++) {
    // 通常は private_key の直前にあるため、同じ距離なら前の行を優先する
    for (const index of [startLine - distance, endLine + distance]) {
      const ids = privateKeyIds(lines[index] ?? '')
      if (ids.length > 0) return ids
    }
  }
  return []
}

/** JSON を文字列として埋め込んだもの（\" など）や YAML も対象にする */
function privateKeyIds(text: string): string[] {
  const matches = text.matchAll(/private_key_id\\*["']?\s*[:=]\s*\\*["']?([0-9a-f]{40})(?![0-9A-Za-z])/g)
  return [...matches].map((match) => match[1]!)
}

export async function resolveFindings(cwd: string, report: GitleaksFinding[]): Promise<ResolvedReport> {
  const result: ResolvedReport = { findings: [], skipped: [], unsupportedRules: {} }
  const places = new Set<string>()

  // 同じファイルを何度も読まず、かつ全ファイルをメモリに溜めないよう、ファイルごとにまとめる
  const byCommit = new Map<string, Map<string, GitleaksFinding[]>>()
  for (const finding of report) {
    if (!Object.hasOwn(EXTRACTORS, finding.RuleID)) {
      result.unsupportedRules[finding.RuleID] = (result.unsupportedRules[finding.RuleID] ?? 0) + 1
      continue
    }
    const files = byCommit.get(finding.Commit) ?? new Map<string, GitleaksFinding[]>()
    byCommit.set(finding.Commit, files)
    files.set(finding.File, [...(files.get(finding.File) ?? []), finding])
  }

  for (const [commit, files] of byCommit) {
    const commitExists = await hasCommit(cwd, commit)
    for (const [path, findings] of files) {
      const content = commitExists ? await readFileAt(cwd, commit, path) : null
      const lines = content?.split('\n')
      for (const finding of findings) {
        const extracted = lines
          ? EXTRACTORS[finding.RuleID]!(lines, finding)
          : commitExists ? 'file_not_readable' : 'commit_not_found'
        if (typeof extracted === 'string') {
          result.skipped.push({ reason: extracted, rule: finding.RuleID, path, line: finding.StartLine, commit })
          continue
        }
        for (const { kind, identifier } of extracted) {
          const place = JSON.stringify([identifier, path])
          // 同じファイルの同じキーは、コミットをまたいでも 1 つの場所として扱う
          if (places.has(place) || !isLeakIdentifier(kind, identifier)) continue
          places.add(place)
          result.findings.push({ kind, identifier, path, line: finding.StartLine, commitSha: commit })
        }
      }
    }
  }
  return result
}
