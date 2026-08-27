// Storybook（ブラウザ実行）では node:crypto を解決できない。
// クライアントコンポーネントがバリデーション定数（@/lib/integration-schemas →
// @seiton/shared/github-private-key 等）を経由して間接的に node:crypto へ到達するため、
// 解決だけ通すスタブを置く。実際に呼び出されたときは黙って動いたことにせず失敗させる

function unavailable(name: string): () => never {
  return () => {
    throw new Error(`node:crypto の ${name} は Storybook では利用できません`)
  }
}

export const createCipheriv = unavailable('createCipheriv')
export const createDecipheriv = unavailable('createDecipheriv')
export const createHash = unavailable('createHash')
export const createPrivateKey = unavailable('createPrivateKey')
export const createPublicKey = unavailable('createPublicKey')
export const generateKeyPairSync = unavailable('generateKeyPairSync')
export const randomBytes = unavailable('randomBytes')
export const timingSafeEqual = unavailable('timingSafeEqual')

export default {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  timingSafeEqual,
}
