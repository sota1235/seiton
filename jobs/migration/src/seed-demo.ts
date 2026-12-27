import { randomBytes } from 'node:crypto'
import { DEMO_ORGANIZATION } from '@seiton/shared/demo'
import { isCredentialStored, seedDemo } from '@seiton/db/seeds/demo'
import { DEMO_INTEGRATIONS } from '@seiton/db/seeds/demo/data'
import { storeCredential, type CredentialPayload } from '@seiton/credentials-db'

/**
 * 公開デモのデータを作る（docs/specs/spec-demo.md）。
 * マイグレーションとプリセットのシード（src/index.ts）を先に済ませておくこと
 */
async function main() {
  await seedDemo()

  // 画面には「設定済み」かどうかしか出ないため、中身のない値を入れる。
  // 鍵は保存しないので、書き込んだ値は誰にも復号できない
  process.env['CREDENTIAL_ENCRYPTION_KEY'] = randomBytes(32).toString('base64')
  for (const integration of DEMO_INTEGRATIONS) {
    if (!isCredentialStored(integration) && integration.type !== 'gcp') continue
    await storeCredential({
      integrationId: integration.id,
      organizationId: DEMO_ORGANIZATION.id,
      integrationType: integration.type,
      payload: { type: integration.type } as CredentialPayload,
    })
  }

  process.exit(0)
}

main().catch((err) => {
  console.error('[demo] デモデータを作れませんでした:', err)
  process.exit(1)
})
