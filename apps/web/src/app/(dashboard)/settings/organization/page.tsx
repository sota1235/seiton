import { eq } from 'drizzle-orm'
import { db, organizations } from '@seiton/db'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
import { auth } from '@/lib/auth'
import { getDeploymentInfo } from '@/lib/deployment-info'
import { SlackNotificationSection } from '../components/slack-notification-section'
import { DeploymentInfoSection } from '../components/deployment-info-section'

/** 設定の「組織」タブ */
export default async function SettingsOrganizationPage() {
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
    <>
      <SlackNotificationSection />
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
    </>
  )
}
