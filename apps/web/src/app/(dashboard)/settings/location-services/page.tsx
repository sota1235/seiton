'use client'

import { SettingsTabs } from '../components/settings-tabs'
import { ServiceSettingsView } from '../components/service-settings-view'

export default function SettingsLocationServicesPage() {
  return (
    <div className="p-8 max-w-4xl">
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Location のサービス・タイプ管理
        </p>
      </div>

      <SettingsTabs />

      <ServiceSettingsView
        config={{
          presetsPath: '/api/settings/location-service-presets',
          apiBase: '/api/settings/location-services',
          typesSegment: 'types',
          typeLabel: 'タイプ',
          usedByLabel: 'Location',
          description: 'Location のサービス・タイプ管理',
        }}
      />
    </div>
  )
}
