import { isLeakIdentifier, type LeakFindingInput } from '@seiton/shared/leak'

/** シークレットスキャナのレポートの読み取りに使う共通定義（docs/specs/spec-leak-matching.md §2） */

export type SkipReason =
  /** コミットが手元にない（浅いクローンなど） */
  | 'commit_not_found'
  /** コミットはあるが、ファイルを読めない */
  | 'file_not_readable'
  /** 短時間で失効する AWS の一時的な認証情報（ASIA） */
  | 'temporary_credential'
  /** キーの ID が見つからない */
  | 'no_key_id'
  /** コミットメッセージなど、ファイル以外の場所にある */
  | 'not_in_file'
  /** まだコミットしていない変更（git add しただけ）にある */
  | 'not_committed'

/** 見つかった場所。line はファイル名だけで判定するルールでは 0 になる */
type Place = { path: string; line: number; commit: string }

export type SkippedFinding = Place & { reason: SkipReason; rule: string }

export type ResolvedReport = {
  findings: Omit<LeakFindingInput, 'repository'>[]
  skipped: SkippedFinding[]
  /** 対象外のルールで見つかった件数 */
  unsupportedRules: Record<string, number>
}

export type ExtractedKey = Pick<LeakFindingInput, 'kind' | 'identifier'>

export const isCommitHash = (value: string) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)

export class ReportCollector {
  readonly result: ResolvedReport = { findings: [], skipped: [], unsupportedRules: {} }
  private readonly places = new Set<string>()

  /** 取り出したキー、または取り出せなかった理由を記録する */
  add(rule: string, { path, line, commit }: Place, extracted: ExtractedKey[] | SkipReason): void {
    if (typeof extracted === 'string') {
      this.result.skipped.push({ reason: extracted, rule, path, line, commit })
      return
    }
    for (const { kind, identifier } of extracted) {
      const place = JSON.stringify([identifier, path])
      // 同じファイルの同じキーは、コミットをまたいでも 1 つの場所として扱う
      if (this.places.has(place) || !isLeakIdentifier(kind, identifier)) continue
      this.places.add(place)
      this.result.findings.push({ kind, identifier, path, line, commitSha: commit })
    }
  }

  addUnsupported(rule: string): void {
    this.result.unsupportedRules[rule] = (this.result.unsupportedRules[rule] ?? 0) + 1
  }
}
