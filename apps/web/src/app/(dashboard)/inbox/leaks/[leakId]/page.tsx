'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { usePermission } from '@/components/auth/permission-provider'
import { BackLink } from '@/components/back-link'
import { ServiceIcon } from '@/components/icons'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list'
import { Page, PageHeader } from '@/components/ui/page'
import { Section } from '@/components/ui/section'
import type { SubmitResult } from '@/lib/api-error'
import type { LeakView } from '@/lib/leak'
import {
  CreateCredentialDialog,
  type CreateCredentialFormData,
} from '../../../inventory/components/create-credential-dialog'
import { requestCreateCredential } from '../../../inventory/create-credential-request'
import { LeakDismissalControl } from '../../components/leak-dismissal-control'
import { LeakPlacesSection } from '../../components/leak-places-section'

type LeakResponse = {
  leak: LeakView
  /** 登録フォームの初期値。組織でそのサービスを使っていなければ null */
  registration: { serviceId: string; keyTypeId: string } | null
}

/** 台帳にない漏洩したキーの詳細。台帳にあるキーは Credential の詳細で扱う */
export default function LeakDetailPage() {
  const { leakId } = useParams<{ leakId: string }>()
  const router = useRouter()
  const { can } = usePermission()
  const [status, setStatus] = useState<'loading' | 'loaded' | 'not_found' | 'failed'>('loading')
  const [data, setData] = useState<LeakResponse | null>(null)
  const [registering, setRegistering] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const fetchLeak = useCallback(async () => {
    try {
      const res = await fetch(`/api/leaks/${leakId}`)
      if (res.status === 404) return setStatus('not_found')
      if (!res.ok) throw new Error('Failed to fetch')
      const body = (await res.json()) as LeakResponse
      // 後から登録・スキャンされて台帳に入ったキーは、Credential の詳細で対応する
      if (body.leak.credentialId) return router.replace(`/inventory/credentials/${body.leak.credentialId}`)
      setData(body)
      setStatus('loaded')
    } catch (err) {
      console.error(err)
      setStatus('failed')
    }
  }, [leakId, router])

  useEffect(() => {
    async function load() {
      await fetchLeak()
    }
    load()
  }, [fetchLeak])

  async function register(form: CreateCredentialFormData): Promise<SubmitResult> {
    setIsSubmitting(true)
    const result = await requestCreateCredential(form)
    // 移動し終えるまで送信中のままにし、二重に登録できないようにする
    if (result.ok) router.push(`/inventory/credentials/${result.credentialId}`)
    else setIsSubmitting(false)
    return result
  }

  if (status !== 'loaded' || !data) {
    return (
      <Page>
        <BackLink path="/inbox">Task に戻る</BackLink>
        {status === 'failed' ? (
          <LoadError
            onRetry={() => {
              setStatus('loading')
              fetchLeak()
            }}
          />
        ) : status === 'not_found' ? (
          <p className="text-muted-foreground">データが見つかりませんでした。</p>
        ) : (
          <LoadingIndicator />
        )}
      </Page>
    )
  }

  const { leak, registration } = data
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
        badges={leak.dismissal ? <Badge>対応不要</Badge> : <Badge tone="danger">台帳になし</Badge>}
        actions={
          <>
            {can('inventory', 'update') && (
              <LeakDismissalControl leak={leak} onChanged={fetchLeak} />
            )}
            {can('inventory', 'create') && (
              <Button variant="primary" onClick={() => setRegistering(true)}>
                Credential を登録
              </Button>
            )}
          </>
        }
      />
      <div className="space-y-6">
        <LeakPlacesSection
          leak={leak}
          description={
            leak.state === 'not_connected'
              ? `${leak.serviceName} を接続していないため、台帳と照合できません。`
              : `接続済みの ${leak.serviceName} には見つかりません。接続していないアカウントのキーか、すでに削除されたキーの可能性があります。`
          }
        />
        <Section title="キーの情報">
          <DescriptionList>
            <DescriptionItem term="識別ヒント" className="font-mono" wide>
              {leak.identifier}
            </DescriptionItem>
          </DescriptionList>
        </Section>
      </div>
      {registering && (
        <CreateCredentialDialog
          open
          onClose={() => setRegistering(false)}
          onSubmit={register}
          isSubmitting={isSubmitting}
          initialFields={{ ...registration, identifierHint: leak.identifier }}
        />
      )}
    </Page>
  )
}
