'use client'

import { ServiceSettingsView } from '../components/service-settings-view'

export default function SettingsServicesPage() {
  return (
    <div className="p-8 max-w-4xl">
      <div className="mb-6">
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground mt-1">
          サービス・キータイプ・ロケーションタイプ管理
        </p>
      </div>

      <ServiceSettingsView />
    </div>
  )
}
