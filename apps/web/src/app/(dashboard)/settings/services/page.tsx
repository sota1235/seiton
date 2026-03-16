'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Plus, ChevronRight, Check } from 'lucide-react'
import { ServiceIcon } from '@/components/icons'
import { usePermission } from '@/components/auth/permission-provider'
import { ServiceDetailDialog } from './components/service-detail-dialog'
import { AddServiceDialog } from './components/add-service-dialog'

type KeyTypeInfo = {
  id: string
  name: string
}

type PresetItem = {
  id: string
  name: string
  iconUrl: string | null
  integrationType: string | null
  isActivated: boolean
  keyTypes: KeyTypeInfo[]
}

type ActiveService = {
  id: string
  name: string
  iconUrl: string | null
  isPreset: boolean
  isActive: boolean
  keyTypes: (KeyTypeInfo & { isPreset: boolean })[]
}

export default function SettingsServicesPage() {
  const { can } = usePermission()
  const canManage = can('settings', 'create')

  const [presets, setPresets] = useState<PresetItem[]>([])
  const [services, setServices] = useState<ActiveService[]>([])
  const [loading, setLoading] = useState(true)
  const [activating, setActivating] = useState<string | null>(null)

  const [detailService, setDetailService] = useState<ActiveService | null>(null)
  const [showAddDialog, setShowAddDialog] = useState(false)

  const fetchData = useCallback(async () => {
    try {
      const [presetsRes, servicesRes] = await Promise.all([
        fetch('/api/settings/service-presets'),
        fetch('/api/settings/services'),
      ])
      if (presetsRes.ok) {
        const data = await presetsRes.json()
        setPresets(data.presets)
      }
      if (servicesRes.ok) {
        const data = await servicesRes.json()
        setServices(data.services)
        // 詳細ダイアログが開いている場合、最新データで更新
        setDetailService((prev) => {
          if (!prev) return null
          const updated = (data.services as ActiveService[]).find((s) => s.id === prev.id)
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
      const res = await fetch('/api/settings/services/activate-preset', {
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
      <div className="p-8 flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span>読み込み中...</span>
      </div>
    )
  }

  return (
    <div className="p-8 max-w-4xl">
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground mt-1">
          サービス・キータイプ管理
        </p>
      </div>

      {/* Preset services */}
      <section className="mb-8">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">プリセットサービス</h3>
        <div className="border rounded-lg divide-y">
          {presets.map((preset) => {
            const activated = preset.isActivated
            const isActivating = activating === preset.id
            return (
              <div key={preset.id} className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className={`w-5 h-5 rounded flex items-center justify-center ${activated ? 'bg-gray-900 text-white' : 'border-2 border-gray-300'}`}>
                    {activated && <Check className="w-3 h-3" />}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ServiceIcon serviceName={preset.name} />
                    <span className="text-sm font-medium text-gray-900">{preset.name}</span>
                    <span className="text-xs text-gray-400 ml-1">
                      キータイプ: {preset.keyTypes.length}件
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
              <div key={svc.id} className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <ServiceIcon serviceName={svc.name} />
                  <span className="text-sm font-medium text-gray-900">{svc.name}</span>
                  <span className="text-xs text-gray-400 ml-1">
                    キータイプ: {svc.keyTypes.length}件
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
