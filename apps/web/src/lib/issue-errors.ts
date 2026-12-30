import { NextResponse } from 'next/server'
import { IssueLinkError } from '@seiton/db'
import { CreateIssueError } from './create-issue'
import { GitHubIssuesError } from '@seiton/github-issues'

/**
 * Issue 連携のエラーを HTTP レスポンスに変換する。該当しなければ null を返す。
 * 404 と 409 は、その対象だけの問題に限る（まとめて作成するときに、残りを続けるかの判断に使う）
 */
export function issueErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof IssueLinkError) {
    const status = { NOT_FOUND: 404, ALREADY_LINKED: 409, NOT_CONNECTED: 400, INVALID_LABELS: 400 }[err.code]
    return NextResponse.json({ error: err.message }, { status })
  }
  if (err instanceof CreateIssueError) {
    return NextResponse.json({ error: err.message }, { status: err.code === 'NOT_CONNECTED' ? 400 : 409 })
  }
  if (err instanceof GitHubIssuesError) {
    return NextResponse.json({ error: err.message }, { status: err.code === 'INVALID_CONNECTION' ? 400 : 502 })
  }
  return null
}
