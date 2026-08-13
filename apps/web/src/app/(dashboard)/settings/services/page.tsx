'use client'

import { SettingsTabs } from '../components/settings-tabs'
import { ServiceSettingsView } from '../components/service-settings-view'

export default function SettingsServicesPage() {
  return (
    <div className="p-8 max-w-4xl">
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Credential のサービス・キータイプ管理
        </p>
      </div>

      <SettingsTabs />

      <ServiceSettingsView
        config={{
          presetsPath: '/api/settings/service-presets',
          apiBase: '/api/settings/services',
          typesSegment: 'key-types',
          typeLabel: 'キータイプ',
          usedByLabel: 'Credential',
          description: 'Credential のサービス・キータイプ管理',
        }}
      />
    </div>
  )
}
