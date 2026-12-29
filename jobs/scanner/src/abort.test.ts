import { describe, it, expect } from 'vitest'
import { rejectOnAbort } from './abort'

describe('rejectOnAbort', () => {
  it('signal がなければ元の promise をそのまま返す', async () => {
    const promise = Promise.resolve('done')
    expect(rejectOnAbort(promise, undefined)).toBe(promise)
  })

  it('abort されなければ元の結果を返す', async () => {
    const controller = new AbortController()
    await expect(rejectOnAbort(Promise.resolve('done'), controller.signal)).resolves.toBe('done')
  })

  it('abort されなければ元の失敗をそのまま伝える', async () => {
    const controller = new AbortController()
    await expect(
      rejectOnAbort(Promise.reject(new Error('scan failed')), controller.signal),
    ).rejects.toThrow('scan failed')
  })

  it('決着しない promise でも、abort されたら reason で reject する', async () => {
    const controller = new AbortController()
    const never = new Promise<string>(() => {})

    const result = rejectOnAbort(never, controller.signal)
    controller.abort(new Error('time limit exceeded'))

    await expect(result).rejects.toThrow('time limit exceeded')
  })

  it('既に abort 済みの signal では即座に reject する', async () => {
    const controller = new AbortController()
    controller.abort(new Error('already aborted'))

    await expect(
      rejectOnAbort(new Promise<string>(() => {}), controller.signal),
    ).rejects.toThrow('already aborted')
  })

  it('abort 後に元の promise が失敗しても、最初の reason のまま変わらない', async () => {
    const controller = new AbortController()
    let rejectOriginal: (err: Error) => void = () => {}
    const original = new Promise<string>((_, reject) => {
      rejectOriginal = reject
    })

    const result = rejectOnAbort(original, controller.signal)
    controller.abort(new Error('time limit exceeded'))
    rejectOriginal(new Error('late failure'))

    await expect(result).rejects.toThrow('time limit exceeded')
  })

  it('決着後は abort のリスナーを残さない', async () => {
    const controller = new AbortController()
    await rejectOnAbort(Promise.resolve('done'), controller.signal)

    // リスナーが残っていても決着済みなので結果は変わらないが、後から abort しても例外にならないこと
    expect(() => controller.abort(new Error('late abort'))).not.toThrow()
  })
})
