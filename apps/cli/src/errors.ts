/** exit code の一覧（docs/specs/spec-cli.md §6.3） */
export const EXIT_CODES = {
  FAILURE: 1,
  USAGE: 2,
  AUTH: 3,
  FORBIDDEN: 4,
  NOT_FOUND: 5,
  CONFLICT: 6,
  VALIDATION: 7,
  CONNECTION: 8,
} as const

type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES]

/** 利用者に見せるエラー。stderr に JSON で出し、`exitCode` で終了する */
export class CliError extends Error {
  readonly code: string
  readonly exitCode: ExitCode
  readonly status: number | undefined
  readonly details: unknown

  constructor(
    code: string,
    message: string,
    exitCode: ExitCode,
    extra: { status?: number; details?: unknown } = {},
  ) {
    super(message)
    this.name = 'CliError'
    this.code = code
    this.exitCode = exitCode
    this.status = extra.status
    this.details = extra.details
  }

  toJSON() {
    // undefined のフィールドは JSON.stringify が落とす
    return { error: { code: this.code, message: this.message, status: this.status, details: this.details } }
  }
}

export const usageError = (message: string) => new CliError('USAGE', message, EXIT_CODES.USAGE)
export const configError = (message: string) => new CliError('CONFIG', message, EXIT_CODES.CONNECTION)
export const notLoggedInError = (message: string) => new CliError('UNAUTHORIZED', message, EXIT_CODES.AUTH)

type ApiErrorBody = { error?: unknown; code?: unknown } | null

/** API のエラーレスポンスを、次に取るべき行動を含むエラーに変換する */
export function apiError(status: number, body: ApiErrorBody, baseUrl: string): CliError {
  const serverCode = typeof body?.code === 'string' ? body.code : null
  const serverMessage = typeof body?.error === 'string' ? body.error : null
  const extra = { status }

  switch (status) {
    case 400:
      return typeof body?.error === 'object' && body.error !== null
        ? new CliError(
            'VALIDATION',
            'The server rejected the input. Fix the fields listed in details.fieldErrors.',
            EXIT_CODES.VALIDATION,
            { status, details: body.error },
          )
        : new CliError(serverCode ?? 'VALIDATION', serverMessage ?? 'Bad request.', EXIT_CODES.VALIDATION, extra)
    case 401:
      if (serverCode === 'TOKEN_REUSED') {
        return new CliError(
          serverCode,
          'This login was revoked because an old refresh token was used again. If you did not copy or restore the saved login yourself, it may have been stolen: tell the seiton admin. Run `seiton auth login` to log in again.',
          EXIT_CODES.AUTH,
          extra,
        )
      }
      return serverCode === 'TOKEN_EXPIRED' || serverCode === 'TOKEN_REVOKED'
        ? new CliError(
            serverCode,
            `The API token has ${serverCode === 'TOKEN_EXPIRED' ? 'expired' : 'been revoked'}. Run \`seiton auth login\`, or ask the user to issue a new one at ${baseUrl}/settings/api-tokens.`,
            EXIT_CODES.AUTH,
            extra,
          )
        : new CliError(
            serverCode ?? 'UNAUTHORIZED',
            'Not authenticated. Run `seiton auth login` (or set SEITON_TOKEN).',
            EXIT_CODES.AUTH,
            extra,
          )
    case 403: {
      const message =
        serverCode === 'TOKEN_SCOPE'
          ? 'The scope of this API token does not allow this. Run `seiton auth login` again and approve it with write scope.'
          : serverCode === 'TOKEN_NOT_ALLOWED'
            ? `This operation is only available in the web UI (${baseUrl}).`
            : serverMessage && serverMessage !== 'Forbidden'
              ? serverMessage
              : 'Your role is not allowed to do this. Ask an admin.'
      return new CliError(serverCode ?? 'FORBIDDEN', message, EXIT_CODES.FORBIDDEN, extra)
    }
    case 404:
      return new CliError(
        serverCode ?? 'NOT_FOUND',
        'Not found. Use the matching `list` command to find a valid id.',
        EXIT_CODES.NOT_FOUND,
        extra,
      )
    case 409:
      return new CliError(serverCode ?? 'CONFLICT', serverMessage ?? 'Conflict.', EXIT_CODES.CONFLICT, extra)
    case 429:
      return new CliError(
        'RATE_LIMITED',
        'Too many requests. Wait a minute, send fewer requests in parallel, and try again.',
        EXIT_CODES.FAILURE,
        extra,
      )
    default:
      return new CliError(
        serverCode ?? 'SERVER',
        serverMessage ?? `The server returned an unexpected status (${status}).`,
        EXIT_CODES.FAILURE,
        extra,
      )
  }
}
