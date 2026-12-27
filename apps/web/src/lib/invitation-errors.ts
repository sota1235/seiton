import { NextResponse } from 'next/server'
import { InvitationServiceError } from '@seiton/db'

export function invitationErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof InvitationServiceError)) return null
  return NextResponse.json({ error: err.message, code: err.code }, { status: err.code === 'NOT_FOUND' ? 404 : 409 })
}
