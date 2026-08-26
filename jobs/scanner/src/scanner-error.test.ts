import { describe, it, expect, vi, beforeEach } from 'vitest'
import { logScannerError } from './scanner-error'

describe('logScannerError', () => {
  beforeEach(() => vi.clearAllMocks())

  it('403 エラーは console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Forbidden'), { status: 403 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 403)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('404 エラーは console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Not Found'), { status: 404 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 404)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('500 エラーは console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Internal Server Error'), { status: 500 })
    logScannerError('fetching secrets', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Error (code 500)')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('AWS SDK の AccessDeniedException は console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    // AWS SDK v3 の例外は status / 数値 code を持たず $metadata に HTTP ステータスが入る
    const err = Object.assign(new Error('User is not authorized to perform: secretsmanager:ListSecrets'), {
      name: 'AccessDeniedException',
      $metadata: { httpStatusCode: 403, requestId: 'req-1' },
    })
    logScannerError('fetching Secrets Manager secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 403)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('AWS SDK のスロットリングは console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Rate exceeded'), {
      name: 'ThrottlingException',
      $metadata: { httpStatusCode: 429 },
    })
    logScannerError('fetching IAM access keys', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Error (code 429)')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('$metadata に httpStatusCode がない場合は従来どおり分類を続ける', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Network failure'), { $metadata: { attempts: 3 } })
    logScannerError('fetching IAM users', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Unexpected error')

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('gRPC PERMISSION_DENIED (code 7) は console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('PERMISSION_DENIED'), { code: 7 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 7)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('gRPC UNAUTHENTICATED (code 16) は console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('UNAUTHENTICATED'), { code: 16 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 16)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('gRPC UNAVAILABLE (code 14) は console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('UNAVAILABLE'), { code: 14 })
    logScannerError('fetching secrets', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Error (code 14)')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('HTTP ステータスも gRPC コードも持たないエラーは console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    logScannerError('fetching secrets', new Error('Network timeout'))

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Unexpected error')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })
})
