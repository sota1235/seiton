import { eq } from 'drizzle-orm'
import { db, listAllowedDomains, organizations } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { DocsLink } from '@/components/docs-link'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Section } from '@/components/ui/section'
import { auth } from '@/lib/auth'
import { loadCurrentRole } from '@/lib/current-role'
import { getDeploymentInfo } from '@/lib/deployment-info'
import { JoinPolicyForm } from '../components/join-policy-form'
import { SlackNotificationSection } from '../components/slack-notification-section'
import { DeadlineDmSection } from '../components/deadline-dm-section'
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

  const canManage = session?.user ? hasPermission(await loadCurrentRole(session.user.id), 'settings', 'update') : false
  const allowedDomains = organization ? await listAllowedDomains(organization.id) : []

  // auth() が Cookie を読むためこのページは動的レンダリングされる。
  // 環境変数はリクエスト時に読まれるので、イメージに焼き込んだ値がそのまま反映される
  const deploymentInfo = getDeploymentInfo()

  return (
    <>
      {organization && (
        <Section title="参加のしかた" data-testid="joining-section">
          <p className="mb-4 text-sm text-muted-foreground">
            新しい人がこの組織に入る方法です。すでにいる人には影響しません。{' '}
            <DocsLink slug="settings/joining" label="参加のしかたの設定方法を見る" />
          </p>
          {canManage ? (
            <JoinPolicyForm initialDomains={allowedDomains} />
          ) : (
            <DescriptionList>
              <DescriptionItem term="方式">
                {allowedDomains.length > 0 ? '指定ドメインを許可' : '招待のみ'}
              </DescriptionItem>
              {allowedDomains.length > 0 && (
                <DescriptionItem term="許可するドメイン">{allowedDomains.join('、')}</DescriptionItem>
              )}
            </DescriptionList>
          )}
        </Section>
      )}
      <SlackNotificationSection />
      {organization && (
        <DeadlineDmSection initialEnabled={organization.deadlineDmEnabled} canManage={canManage} />
      )}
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
