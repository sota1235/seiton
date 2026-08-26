'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Plus, ChevronRight, Check } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'
import { usePermission } from '@/components/auth/permission-provider'
import { DocsLink } from '@/components/docs-link'
import { ServiceDetailDialog } from './service-detail-dialog'
import { AddServiceDialog } from './add-service-dialog'

const PRESETS_PATH = '/api/settings/service-presets'
const API_BASE = '/api/settings/services'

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

function typeCountLabel(item: { keyTypes: TypeInfo[]; locationTypes: TypeInfo[] }): string {
  return `キータイプ: ${item.keyTypes.length}件・ロケーションタイプ: ${item.locationTypes.length}件`
}

export function ServiceSettingsView() {
  const { can } = usePermission()
  const canManage = can('settings', 'create')

  const [presets, setPresets] = useState<PresetItem[]>([])
  const [services, setServices] = useState<ServiceSettingsService[]>([])
  const [loading, setLoading] = useState(true)
  const [activating, setActivating] = useState<string | null>(null)

  const [detailService, setDetailService] = useState<ServiceSettingsService | null>(null)
  const [showAddDialog, setShowAddDialog] = useState(false)

  const fetchData = useCallback(async () => {
    try {
      const [presetsRes, servicesRes] = await Promise.all([
        fetch(PRESETS_PATH),
        fetch(API_BASE),
      ])
      if (presetsRes.ok) {
        const data = await presetsRes.json()
        setPresets(
          (data.presets as PresetItem[]).map((p) => ({ ...p, iconUrl: p.iconUrl ?? null })),
        )
      }
      if (servicesRes.ok) {
        const data = await servicesRes.json()
        const normalized = (data.services as ServiceSettingsService[]).map(
          (s) => ({ ...s, iconUrl: s.iconUrl ?? null }),
        )
        setServices(normalized)
        // 詳細ダイアログが開いている場合、最新データで更新
        setDetailService((prev) => {
          if (!prev) return null
          const updated = normalized.find((s) => s.id === prev.id)
          return updated ?? null
        })
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  async function handleActivate(presetId: string) {
    setActivating(presetId)
    try {
      const res = await fetch(`${API_BASE}/activate-preset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId }),
      })
      if (res.ok) {
        await fetchData()
      }
    } finally {
      setActivating(null)
    }
  }

  function handleManage(serviceId: string) {
    const svc = services.find((s) => s.id === serviceId)
    if (svc) setDetailService(svc)
  }

  const customServices = services.filter((s) => !s.isPreset)

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span>読み込み中...</span>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4">
        <DocsLink slug="settings/services" label="サービス設定の考え方を見る" />
      </div>

      {/* Preset services */}
      <section className="mb-8">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">プリセットサービス</h3>
        <div className="border rounded-lg divide-y">
          {presets.map((preset) => {
            const activated = preset.isActivated
            const isActivating = activating === preset.id
            return (
              <div
                key={preset.id}
                data-testid="service-row"
                className="flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-5 h-5 rounded flex items-center justify-center ${activated ? 'bg-gray-900 text-white' : 'border-2 border-gray-300'}`}>
                    {activated && <Check className="w-3 h-3" />}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ServiceIcon serviceName={preset.name} />
                    <span className="text-sm font-medium text-gray-900">{preset.name}</span>
                    <span className="text-xs text-gray-400 ml-1">
                      {typeCountLabel(preset)}
                    </span>
                  </div>
                </div>
                <div>
                  {activated ? (
                    <button
                      onClick={() => {
                        const svc = services.find((s) => s.isPreset && s.name === preset.name)
                        if (svc) handleManage(svc.id)
                      }}
                      className="text-sm text-gray-600 hover:text-gray-900 flex items-center gap-1 transition-colors"
                    >
                      管理
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  ) : canManage ? (
                    <button
                      onClick={() => handleActivate(preset.id)}
                      disabled={isActivating}
                      className="text-sm text-blue-600 hover:text-blue-800 disabled:opacity-50 transition-colors"
                    >
                      {isActivating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        '有効化'
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Custom services */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-700">カスタムサービス</h3>
          {canManage && (
            <button
              onClick={() => setShowAddDialog(true)}
              className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              サービスを追加
            </button>
          )}
        </div>
        {customServices.length === 0 ? (
          <div className="border rounded-lg px-4 py-8 text-center">
            <p className="text-sm text-gray-500">カスタムサービスはまだ追加されていません。</p>
          </div>
        ) : (
          <div className="border rounded-lg divide-y">
            {customServices.map((svc) => (
              <div
                key={svc.id}
                data-testid="service-row"
                className="flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-1.5">
                  <ServiceIcon serviceName={svc.name} />
                  <span className="text-sm font-medium text-gray-900">{svc.name}</span>
                  <span className="text-xs text-gray-400 ml-1">
                    {typeCountLabel(svc)}
                  </span>
                </div>
                <button
                  onClick={() => handleManage(svc.id)}
                  className="text-sm text-gray-600 hover:text-gray-900 flex items-center gap-1 transition-colors"
                >
                  管理
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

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
    </div>
  )
}
