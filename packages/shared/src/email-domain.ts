/** 1 つの組織で許可できるドメインの数 */
export const ALLOWED_DOMAIN_MAX = 20
export const EMAIL_DOMAIN_MAX_LENGTH = 253

/**
 * 誰でもアドレスを作れるメールサービス。許可すると、知らない人が組織に入れてしまう。
 * 増やすときは、既存の組織に登録済みのものが残っていないかも確かめる
 */
const FREE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'outlook.jp',
  'hotmail.com',
  'hotmail.co.jp',
  'live.com',
  'live.jp',
  'msn.com',
  'yahoo.com',
  'yahoo.co.jp',
  'ymail.ne.jp',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'mail.com',
  'zoho.com',
])

const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/

export function isFreeEmailDomain(domain: string): boolean {
  return FREE_EMAIL_DOMAINS.has(domain.toLowerCase())
}

/** 入力されたドメインを、比較に使う形（小文字・先頭の @ なし）にそろえる。形式が正しくなければ null */
export function normalizeEmailDomain(input: string): string | null {
  const domain = input.trim().toLowerCase().replace(/^@/, '')
  return domain.length <= EMAIL_DOMAIN_MAX_LENGTH && DOMAIN_PATTERN.test(domain) ? domain : null
}

export type AllowedDomainsInput = { domains: string[] } | { error: string }

/** 許可するドメインの入力を検証する。画面と API で同じ規則を使う */
export function parseAllowedDomains(inputs: readonly string[]): AllowedDomainsInput {
  const domains = new Set<string>()
  for (const input of inputs) {
    if (input.trim() === '') continue
    const domain = normalizeEmailDomain(input)
    if (!domain) return { error: `「${input.trim()}」はドメインの形式ではありません。example.com のように入力してください` }
    if (isFreeEmailDomain(domain)) {
      return { error: `${domain} は誰でもアドレスを作れるため、許可できません` }
    }
    domains.add(domain)
  }
  if (domains.size > ALLOWED_DOMAIN_MAX) return { error: `ドメインは ${ALLOWED_DOMAIN_MAX} 個まで登録できます` }
  return { domains: [...domains].sort() }
}
