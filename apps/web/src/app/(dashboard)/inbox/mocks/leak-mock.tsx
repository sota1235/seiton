'use client'

/**
 * 漏洩したキーの画面モック（docs/specs/spec-leak-matching.md）。Storybook でだけ使い、アプリからは参照しない。
 * 実装するときは、ここから部品を切り出して本来の場所へ移し、このディレクトリは消す
 */

import { useState } from 'react'
import { BackLink } from '@/components/back-link'
import { Dialog } from '@/components/dialog'
import { ExternalLink } from '@/components/external-link'
import { FormFooter } from '@/components/form-footer'
import { ServiceIcon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button, buttonClass } from '@/components/ui/button'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Field, Select, Textarea } from '@/components/ui/field'
import { List, ListRow } from '@/components/ui/list'
import { Page, PageHeader } from '@/components/ui/page'
import { Section, SectionCount } from '@/components/ui/section'
import { Tabs } from '@/components/ui/tabs'
import { formatDate } from '@/lib/utils'
import { CredentialInfoSection } from '../../inventory/[nhiId]/components/credential-info-section'
import { AdminListSection } from '../../inventory/components/admin-list-section'
import { CredentialDetailHeader } from '../../inventory/credentials/[credentialId]/components/credential-detail-header'
import { LinkedLocationsSection } from '../../inventory/credentials/[credentialId]/components/linked-locations-section'
import { TaskRow, type TaskItem } from '../components/task-row'
import { ADMINS, CI_DEPLOY_CREDENTIAL, LEAKED_KEYS, LINKED_LOCATIONS, type LeakedKey } from './leak-mock-data'

const noop = () => {}

const STATE_BADGE = {
  active: null,
  unregistered: { tone: 'danger', label: '台帳になし' },
  disabled: { tone: 'warning', label: '無効化済み' },
} as const

const STATE_GUIDANCE = {
  active: '今も使えるキーです。発行元で失効させてください',
  unregistered: '接続済みのアカウントに見つからないキーです。持ち主を確かめてください',
  disabled: '発行元で有効に戻せる状態です。不要なら削除してください',
} as const

function LeakTaskRow({ leak, showType }: { leak: LeakedKey; showType: boolean }) {
  const typeLabel = `${leak.serviceName} / ${leak.keyTypeName}`
  const stateBadge = STATE_BADGE[leak.state]
  return (
    <ListRow
      href={leak.credentialName ? `/inventory/credentials/${leak.id}` : `/inbox/leaks/${leak.id}`}
      icon={<ServiceIcon serviceName={leak.serviceName} className="h-5 w-5 shrink-0" />}
      title={leak.credentialName ?? typeLabel}
      badge={
        <>
          {showType && <Badge tone={leak.state === 'disabled' ? 'warning' : 'danger'}>漏洩</Badge>}
          {leak.dismissed ? (
            <Badge>対応不要</Badge>
          ) : (
            stateBadge && <Badge tone={stateBadge.tone}>{stateBadge.label}</Badge>
          )}
        </>
      }
      description={
        <>
          {leak.credentialName && <span className="mr-2">{typeLabel}</span>}
          <span className="font-mono">••••{leak.identifierHint.slice(-4)}</span>
        </>
      }
      guidance={leak.dismissed ? undefined : STATE_GUIDANCE[leak.state]}
      meta={
        <>
          <span>
            {leak.places[0]!.repository}
            {leak.places.length > 1 && ` ほか ${leak.places.length - 1} 箇所`}
          </span>
          <span>検出: {formatDate(leak.places[0]!.firstDetectedAt)}</span>
        </>
      }
    />
  )
}

const OTHER_TASKS: TaskItem[] = [
  {
    taskType: 'expiring_soon',
    credentialId: 'pages-deploy',
    credentialName: 'pages-deploy',
    serviceName: 'Cloudflare',
    keyTypeName: 'Account API Token',
    identifierHint: '9f2c',
    rotationDueAt: null,
    issuerExpiresAt: new Date(Date.now() + 12.5 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    taskType: 'unlinked',
    locationId: 'stripe',
    identifier: 'STRIPE_SECRET_KEY',
    serviceName: 'GitHub',
    typeName: 'Repository Secret',
    path: 'example-inc/backend',
    firstDetectedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
  },
]

type MockTab = 'all' | 'leaked' | 'expiring_soon' | 'unlinked'

export type LeakTaskScreenProps = {
  initialTab?: MockTab
  /** AWS をまだ接続していない組織。台帳と照合できないので、1 件ずつ並べずに接続を案内する */
  awsConnected?: boolean
}

export function LeakTaskScreen({ initialTab = 'leaked', awsConnected = true }: LeakTaskScreenProps) {
  const [tab, setTab] = useState<MockTab>(initialTab)
  const [showDismissed, setShowDismissed] = useState(false)

  const connected = LEAKED_KEYS.filter((leak) => awsConnected || leak.serviceName !== 'AWS')
  const open = connected.filter((leak) => !leak.dismissed)
  const leaks = tab === 'leaked' && showDismissed ? connected : open
  const leakCount = open.length + (awsConnected ? 0 : 1)
  const others = OTHER_TASKS.filter((task) => tab === 'all' || task.taskType === tab)

  return (
    <Page>
      <PageHeader
        title="Task"
        actions={
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" />
            自分のタスクだけ
          </label>
        }
      />
      <Tabs
        label="タスクの種別"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'all', label: 'すべて', count: leakCount + OTHER_TASKS.length },
          { value: 'leaked', label: '漏洩', count: leakCount },
          { value: 'expiring_soon', label: '期限が近い', count: 1 },
          { value: 'unlinked', label: '未紐付け', count: 1 },
        ]}
        className="mb-6"
      />
      {tab === 'leaked' && (
        <label className="mb-3 flex items-center justify-end gap-2 text-sm">
          <input
            type="checkbox"
            checked={showDismissed}
            onChange={(event) => setShowDismissed(event.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          対応不要にしたものも表示
        </label>
      )}
      <List>
        {(tab === 'all' || tab === 'leaked') && (
          <>
            {leaks.map((leak) => (
              <LeakTaskRow key={leak.id} leak={leak} showType={tab === 'all'} />
            ))}
            {!awsConnected && (
              <ListRow
                href="/integrations"
                icon={<ServiceIcon serviceName="AWS" className="h-5 w-5 shrink-0" />}
                title="AWS のキー 3 件を台帳と照合できません"
                badge={tab === 'all' && <Badge tone="warning">漏洩</Badge>}
                guidance="AWS を接続すると、持ち主と、今も使えるかどうかを確かめられます"
              />
            )}
          </>
        )}
        {others.map((task) => (
          <TaskRow key={task.taskType} task={task} showType={tab === 'all'} />
        ))}
      </List>
    </Page>
  )
}

function LeakPlacesSection({
  leak,
  description,
  actions,
}: {
  leak: LeakedKey
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <Section
      title={
        <>
          漏洩箇所
          <SectionCount count={leak.places.length} />
        </>
      }
      actions={actions}
    >
      {description && <p className="mb-4 text-sm">{description}</p>}
      <List inSection>
        {leak.places.map((place) => (
          <li key={place.url} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
            <div className="min-w-0">
              <ExternalLink href={place.url} className="font-medium [overflow-wrap:anywhere]">
                {place.repository}
              </ExternalLink>
              <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {place.path}:{place.line}
              </p>
            </div>
            <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <span>
                コミット <span className="font-mono">{place.commit}</span>
              </span>
              <span>検出: {formatDate(place.firstDetectedAt)}</span>
            </div>
          </li>
        ))}
      </List>
    </Section>
  )
}

export function DismissLeakDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="この漏洩を対応不要にする">
      <form
        className="space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          onClose()
        }}
      >
        <p className="text-sm">
          タスクから外します。同じキーが別の場所で見つかったときは、もう一度タスクに出します。
        </p>
        <Field htmlFor="dismiss-reason" label="理由" required>
          <Select id="dismiss-reason" required defaultValue="">
            <option value="" disabled>
              選択してください
            </option>
            <option value="test">テスト用・見本のキー</option>
            <option value="revoked">失効を発行元で確認した</option>
            <option value="accepted">リスクを受け入れる</option>
          </Select>
        </Field>
        <Field htmlFor="dismiss-note" label="メモ">
          <Textarea id="dismiss-note" rows={3} maxLength={500} />
        </Field>
        <FormFooter onCancel={onClose} submitLabel="対応不要にする" busyLabel="変更中..." isSubmitting={false} />
      </form>
    </Dialog>
  )
}

/** 台帳にあるキー。Credential の詳細の先頭に「漏洩箇所」を足す */
export function LeakedCredentialScreen() {
  const [dismissing, setDismissing] = useState(false)
  const credential = CI_DEPLOY_CREDENTIAL
  return (
    <Page>
      <BackLink path="/inbox">Task に戻る</BackLink>
      <CredentialDetailHeader
        name={credential.name}
        serviceName={credential.service.name}
        keyTypeName={credential.keyType.name}
        status={credential.status}
        sourceIntegrationId={credential.sourceIntegrationId}
        sourceIntegrationStatus={credential.sourceIntegration.status}
        onEdit={noop}
        onArchive={noop}
        onRestore={noop}
        onSetPlannedAction={noop}
      />
      <div className="space-y-6">
        <LeakPlacesSection
          leak={LEAKED_KEYS[0]!}
          description="今も使えるキーです。ファイルを消しても Git の履歴に残るため、紐付けされた Location のキーを差し替えてから、発行元で失効させてください。失効を確認するとタスクから消えます。"
          actions={
            <>
              <Button size="sm" onClick={() => setDismissing(true)}>
                対応不要にする
              </Button>
              <a
                href={credential.configUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass({ variant: 'primary', size: 'sm' })}
              >
                AWS で失効させる
              </a>
            </>
          }
        />
        <LinkedLocationsSection locations={LINKED_LOCATIONS} onAddLocation={noop} onUnlink={noop} />
        <CredentialInfoSection credential={credential} />
        <AdminListSection admins={ADMINS} onRemove={noop} onAddClick={noop} isRemoving={false} />
      </div>
      <DismissLeakDialog open={dismissing} onClose={() => setDismissing(false)} />
    </Page>
  )
}

/** 台帳にないキー。持ち主を探すための材料だけを出す */
export function UnregisteredLeakScreen({ initialDismissing = false }: { initialDismissing?: boolean }) {
  const [dismissing, setDismissing] = useState(initialDismissing)
  const leak = LEAKED_KEYS.find((key) => key.id === 'unregistered')!
  return (
    <Page>
      <BackLink path="/inbox">Task に戻る</BackLink>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <ServiceIcon serviceName={leak.serviceName} className="h-5 w-5 shrink-0" />
            {leak.serviceName} / {leak.keyTypeName}
          </span>
        }
        badges={<Badge tone="danger">台帳になし</Badge>}
        actions={
          <>
            <Button onClick={() => setDismissing(true)}>対応不要にする</Button>
            <Button variant="primary">Credential を登録</Button>
          </>
        }
      />
      <div className="space-y-6">
        <LeakPlacesSection
          leak={leak}
          description="接続済みの AWS アカウントには見つかりません。別のアカウントのキーか、すでに削除されたキーの可能性があります。"
        />
        <Section title="キーの情報">
          <DescriptionList>
            <DescriptionItem term="サービス">{leak.serviceName}</DescriptionItem>
            <DescriptionItem term="キータイプ">{leak.keyTypeName}</DescriptionItem>
            <DescriptionItem term="識別ヒント" className="font-mono">
              {leak.identifierHint}
            </DescriptionItem>
          </DescriptionList>
        </Section>
      </div>
      <DismissLeakDialog open={dismissing} onClose={() => setDismissing(false)} />
    </Page>
  )
}
