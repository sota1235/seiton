'use client'

import { PermissionsDisplay } from './permissions-display'

export type PermissionsSectionProps = {
  permissions: unknown
}

export function PermissionsSection({ permissions }: PermissionsSectionProps) {
  return (
    <section className="border rounded-lg p-5 bg-white">
      <h3 className="text-sm font-semibold text-gray-900 mb-3">権限情報</h3>
      <PermissionsDisplay permissions={permissions} />
    </section>
  )
}
