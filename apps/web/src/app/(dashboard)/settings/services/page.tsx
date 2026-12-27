import { eq } from 'drizzle-orm'
import { db, organizations } from '@seiton/db'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Page, PageHeader } from '@/components/ui/page'
import { Section } from '@/components/ui/section'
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
    <Page>
      <PageHeader title="Settings" />
      <div className="space-y-6">
        {organization && (
          <Section title="組織情報">
            <DescriptionList>
              <DescriptionItem term="組織名">{organization.name}</DescriptionItem>
              <DescriptionItem term="組織 ID" className="select-all font-mono">
                {organization.id}
              </DescriptionItem>
            </DescriptionList>
          </Section>
        )}
        <DeploymentInfoSection info={deploymentInfo} />
        <SlackNotificationSection />
        <ApiTokensSection />
        <ServiceSettingsView />
      </div>
    </Page>
  )
}
