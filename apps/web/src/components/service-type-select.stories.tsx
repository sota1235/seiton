import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ServiceTypeSelect, type ServiceTypeOption } from './service-type-select'

const mockServices: ServiceTypeOption[] = [
  {
    id: 'lsvc-1',
    name: 'GitHub',
    types: [
      { id: 'ltype-1', name: 'Repository Secret' },
      { id: 'ltype-2', name: 'Organization Secret' },
    ],
  },
  {
    id: 'lsvc-2',
    name: '社内 Vault',
    types: [{ id: 'ltype-3', name: 'KV エントリ' }],
  },
]

function StatefulWrapper(props: { canCreate: boolean; initialServiceId?: string; initialTypeId?: string }) {
  const [serviceId, setServiceId] = useState(props.initialServiceId ?? '')
  const [typeId, setTypeId] = useState(props.initialTypeId ?? '')

  return (
    <div className="max-w-md space-y-4 p-4">
      <ServiceTypeSelect
        services={mockServices}
        serviceId={serviceId}
        typeId={typeId}
        onChange={(svc, type) => {
          setServiceId(svc)
          setTypeId(type)
        }}
        canCreate={props.canCreate}
        createServicePath="/api/settings/location-services"
        createTypePath={(svc) => `/api/settings/location-services/${svc}/types`}
        onOptionsReload={async () => {}}
        typeLabel="タイプ"
      />
    </div>
  )
}

const meta = {
  title: 'Components/ServiceTypeSelect',
  component: StatefulWrapper,
  tags: ['autodocs'],
} satisfies Meta<typeof StatefulWrapper>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    canCreate: true,
  },
}

export const WithoutCreatePermission: Story = {
  args: {
    canCreate: false,
  },
}

export const Preselected: Story = {
  args: {
    canCreate: true,
    initialServiceId: 'lsvc-1',
    initialTypeId: 'ltype-1',
  },
}
