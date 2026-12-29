import { containsSecretValue } from '@seiton/shared/secret-value'
import { usageError } from './errors'

/** API に送る前に、値がキーそのものを含んでいれば拒否する。エラーには値を含めない */
export function assertNoSecret(name: string, value: string): void {
  if (!containsSecretValue(value)) return
  throw usageError(
    `${name} contains what looks like a secret, so nothing was sent. seiton must not store secrets: remove the value and refer to the key by its last 4 characters. If the value was exposed, rotate the key.`,
  )
}
