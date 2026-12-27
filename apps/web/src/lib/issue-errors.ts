import { NextResponse } from 'next/server'
import { IssueLinkError } from '@seiton/db'
import { CreateIssueError } from './create-issue'
import { GitHubIssuesError } from '@seiton/github-issues'

/** Issue 連携のエラーを HTTP レスポンスに変換する。該当しなければ null を返す */
export function issueErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof IssueLinkError) {
    return NextResponse.json({ error: err.message }, { status: err.code === 'NOT_FOUND' ? 404 : 409 })
  }
  if (err instanceof CreateIssueError) {
    return NextResponse.json({ error: err.message }, { status: 409 })
  }
  if (err instanceof GitHubIssuesError) {
    return NextResponse.json({ error: err.message }, { status: err.code === 'INVALID_CONNECTION' ? 400 : 502 })
  }
  return null
}
