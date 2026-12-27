import { eq } from 'drizzle-orm'
import { db, organizations } from '@seiton/db'
import { auth } from '@/lib/auth'
import { getDeploymentInfo } from '@/lib/deployment-info'
import { ServiceSettingsView } from '../components/service-settings-view'
import { SlackNotificationSection } from '../components/slack-notification-section'
import { ApiTokensSection } from '../components/api-tokens-section'
import { DeploymentInfoSection } from '../components/deployment-info-section'

export default async function SettingsServicesPage() {
  const session = await auth()
  const organizationId = session?.user?.organizationId
  const organization = organizationId
    ? await db.query.organizations.findFirst({
        where: eq(organizations.id, organizationId),
      })
    : null

  // auth() が Cookie を読むためこのページは動的レンダリングされる。
  // 環境変数はリクエスト時に読まれるので、イメージに焼き込んだ値がそのまま反映される
  const deploymentInfo = getDeploymentInfo()

  return (
    <div className="p-4 sm:p-8 max-w-4xl">
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground mt-1">
          サービス・キータイプ・ロケーションタイプ管理
        </p>
      </div>

      {organization && (
        <section className="mb-8">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">組織情報</h3>
          <div className="border rounded-lg divide-y">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-sm text-gray-600">組織名</span>
              <span className="text-sm font-medium text-gray-900">{organization.name}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-sm text-gray-600">組織 ID</span>
              <code className="text-sm text-gray-900 bg-gray-50 border rounded px-2 py-0.5 select-all">
                {organization.id}
              </code>
            </div>
          </div>
        </section>
      )}

      <DeploymentInfoSection info={deploymentInfo} />

      <SlackNotificationSection />

      <ApiTokensSection />

      <ServiceSettingsView />
    </div>
  )
}
