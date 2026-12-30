'use client'

import { useEffect, useState, useCallback } from 'react'
import { Box, Plus } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'
import { usePermission } from '@/components/auth/permission-provider'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadError } from '@/components/load-error'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { apiErrorMessage } from '@/lib/api-error'
import { ServiceDetailDialog } from './service-detail-dialog'
import { AddServiceDialog } from './add-service-dialog'

const PRESETS_PATH = '/api/settings/service-presets'
const API_BASE = '/api/settings/services'
const ACTIVATE_ERROR = 'サービスの有効化に失敗しました。'

type TypeInfo = {
  id: string
  name: string
}

export type ServiceSettingsService = {
  id: string
  name: string
  iconUrl: string | null
  isPreset: boolean
  isActive: boolean
  keyTypes: (TypeInfo & { isPreset: boolean })[]
  locationTypes: (TypeInfo & { isPreset: boolean })[]
}

type PresetItem = {
  id: string
  name: string
  iconUrl: string | null
  integrationType: string | null
  isActivated: boolean
  keyTypes: TypeInfo[]
  locationTypes: TypeInfo[]
}

/** サービス 1 件の行。右端に、有効化か管理のボタンを置く */
function ServiceRow({
  service,
  isCustom = false,
  status,
  children,
}: {
  service: { name: string; keyTypes: TypeInfo[]; locationTypes: TypeInfo[] }
  isCustom?: boolean
  /** 直前の操作の結果。渡すと、タイプの件数の代わりに出す */
  status?: string
  children: React.ReactNode
}) {
  const typeCounts = [
    { label: 'キータイプ', count: service.keyTypes.length },
    { label: 'ロケーションタイプ', count: service.locationTypes.length },
  ].filter(({ count }) => count > 0)

  return (
    <li data-testid="service-row" className="flex min-h-14 items-center justify-between gap-3 px-5 py-2">
      <div className="flex min-w-0 items-center gap-3">
        {isCustom ? (
          <Box className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ServiceIcon serviceName={service.name} />
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-sm font-medium [overflow-wrap:anywhere]">{service.name}</p>
            {isCustom && <Badge>カスタム</Badge>}
          </div>
          {status ? (
            <p role="status" className="text-xs text-success">
              {status}
            </p>
          ) : (
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {typeCounts.length === 0
                ? 'タイプ 0 件'
                : typeCounts.map(({ label, count }) => (
                    <span key={label}>
                      {label} {count} 件
                    </span>
                  ))}
            </p>
          )}
        </div>
      </div>
      {children}
    </li>
  )
}

export function ServiceSettingsView() {
  const { can } = usePermission()
  const canManage = can('settings', 'create')

  const [presets, setPresets] = useState<PresetItem[]>([])
  const [services, setServices] = useState<ServiceSettingsService[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [activating, setActivating] = useState<string | null>(null)
  // この画面で有効にしたプリセット。押した行が消えて見失わないよう、開き直すまで元の一覧にも残す
  const [justActivatedIds, setJustActivatedIds] = useState<ReadonlySet<string>>(new Set())
  const [activateError, setActivateError] = useState<string | null>(null)

  const [detailService, setDetailService] = useState<ServiceSettingsService | null>(null)
  const [showAddDialog, setShowAddDialog] = useState(false)

  const fetchData = useCallback(async () => {
    try {
      const [presetsRes, servicesRes] = await Promise.all([
        fetch(PRESETS_PATH),
        fetch(API_BASE),
      ])
      if (!presetsRes.ok || !servicesRes.ok) {
        throw new Error(`HTTP ${presetsRes.status} / ${servicesRes.status}`)
      }
      const [presetsData, data] = await Promise.all([presetsRes.json(), servicesRes.json()])
      setPresets(
        (presetsData.presets as PresetItem[]).map((p) => ({ ...p, iconUrl: p.iconUrl ?? null })),
      )
      const normalized = (data.services as ServiceSettingsService[]).map(
        (s) => ({ ...s, iconUrl: s.iconUrl ?? null }),
      )
      setServices(normalized)
      setLoadFailed(false)
      // 詳細ダイアログが開いている場合、最新データで更新
      setDetailService((prev) => {
        if (!prev) return null
        const updated = normalized.find((s) => s.id === prev.id)
        return updated ?? null
      })
    } catch (err) {
      console.error(err)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  async function handleActivate(presetId: string) {
    setActivating(presetId)
    setActivateError(null)
    try {
      const res = await fetch(`${API_BASE}/activate-preset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId }),
      })
      if (res.ok) {
        setJustActivatedIds((prev) => new Set(prev).add(presetId))
        await fetchData()
      } else {
        setActivateError(await apiErrorMessage(res, ACTIVATE_ERROR))
      }
    } catch (err) {
      console.error(err)
      setActivateError(ACTIVATE_ERROR)
    } finally {
      setActivating(null)
    }
  }

  const manageButton = (service: ServiceSettingsService) => (
    <Button size="sm" onClick={() => setDetailService(service)}>
      {canManage ? 'タイプを管理する' : 'タイプを見る'}
    </Button>
  )

  const findPresetService = (preset: PresetItem) => services.find((s) => s.isPreset && s.name === preset.name)
  // プリセットは定義の順、カスタムはその後に名前の順で並べる
  const activeServices = [
    ...presets.flatMap((preset) => findPresetService(preset) ?? []),
    ...services.filter((s) => !s.isPreset).sort((a, b) => a.name.localeCompare(b.name, 'ja')),
  ]
  // 有効にできない人には、操作できない一覧を出さない
  const addablePresets = canManage ? presets.filter((p) => !p.isActivated || justActivatedIds.has(p.id)) : []

  if (loading) return <LoadingIndicator />
  // 一度表示したあとの再取得に失敗したときは、開いているダイアログごと消さないよう一覧を残す
  if (loadFailed && services.length === 0 && presets.length === 0) {
    return <LoadError message="サービスの取得に失敗しました。" onRetry={fetchData} />
  }

  return (
    <>
      {loadFailed && <ErrorBanner message="サービスの一覧を更新できませんでした。ページを再読み込みしてください。" />}

      <Section
        title="有効なサービス"
        aria-label="有効なサービス"
        actions={
          canManage && (
            <Button size="sm" icon={<Plus />} onClick={() => setShowAddDialog(true)}>
              カスタムサービスを追加
            </Button>
          )
        }
      >
        <DocsLink slug="settings/services" label="サービス設定の考え方を見る" className="mb-4" />
        {activeServices.length === 0 ? (
          <p className="text-sm text-muted-foreground">有効なサービスはまだありません。</p>
        ) : (
          <ul className="-mx-5 -mb-5 divide-y border-t">
            {activeServices.map((service) => (
              <ServiceRow key={service.id} service={service} isCustom={!service.isPreset}>
                {manageButton(service)}
              </ServiceRow>
            ))}
          </ul>
        )}
      </Section>

      {addablePresets.length > 0 && (
        <Section title="プリセットから追加" aria-label="プリセットから追加">
          {activateError && <ErrorBanner message={activateError} className="mb-4" />}
          <ul className="-mx-5 -mb-5 divide-y border-t">
            {addablePresets.map((preset) => {
              const activated = preset.isActivated ? findPresetService(preset) : undefined
              return (
                <ServiceRow key={preset.id} service={preset} status={activated && '有効にしました'}>
                  {activated ? (
                    manageButton(activated)
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => handleActivate(preset.id)}
                      busy={activating === preset.id}
                      busyLabel="有効化中..."
                    >
                      有効化する
                    </Button>
                  )}
                </ServiceRow>
              )
            })}
          </ul>
        </Section>
      )}

      <ServiceDetailDialog
        service={detailService}
        onClose={() => setDetailService(null)}
        onUpdated={fetchData}
        canManage={canManage}
      />

      <AddServiceDialog
        open={showAddDialog}
        onClose={() => setShowAddDialog(false)}
        onCreated={fetchData}
      />
    </>
  )
}
