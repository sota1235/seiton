/**
 * signal が abort されたら、promise の決着を待たずに signal.reason で reject する。
 *
 * Promise はキャンセルできないため、元の処理は裏で動き続ける（結果は捨てられる）。
 * 呼び出し側は abort 後すぐに失敗を記録して戻れるようになるだけで、残った処理を止める
 * 効果はない。スキャン本体の残りは、scanner がプロセスを再起動して止める（worker.ts）。
 */
export function rejectOnAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)

    // then で両方の結果を受けるため、abort で先に reject した後に元の promise が
    // reject しても unhandled rejection にはならない（決着済みの reject は無視される）
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )

    if (signal.aborted) {
      onAbort()
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}
