import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { credentialServicePresets } from '../schema/credential-service-presets'
import { credentialKeyTypePresets } from '../schema/credential-key-type-presets'

type PresetDefinition = {
  name: string
  iconUrl?: string
  integrationType?: string
  displayOrder: number
  keyTypes: { name: string; displayOrder: number }[]
}

const PRESET_SERVICES: PresetDefinition[] = [
  {
    name: 'GitHub',
    integrationType: 'github',
    displayOrder: 0,
    keyTypes: [
      { name: 'PAT (classic)', displayOrder: 0 },
      { name: 'PAT (fine-grained)', displayOrder: 1 },
      { name: 'GitHub App Private Key', displayOrder: 2 },
      { name: 'Deploy Key', displayOrder: 3 },
    ],
  },
  {
    name: 'Google Cloud',
    integrationType: 'gcp',
    displayOrder: 1,
    keyTypes: [
      { name: 'Service Account Key', displayOrder: 0 },
      { name: 'API Key', displayOrder: 1 },
    ],
  },
  {
    name: 'AWS',
    integrationType: 'aws',
    displayOrder: 2,
    keyTypes: [
      { name: 'IAM Access Key', displayOrder: 0 },
      { name: 'Secrets Manager', displayOrder: 1 },
    ],
  },
  {
    name: 'Slack',
    displayOrder: 3,
    keyTypes: [
      { name: 'Bot Token', displayOrder: 0 },
      { name: 'User Token', displayOrder: 1 },
      { name: 'Webhook URL', displayOrder: 2 },
    ],
  },
  {
    name: 'Stripe',
    displayOrder: 4,
    keyTypes: [
      { name: 'Secret Key', displayOrder: 0 },
      { name: 'Publishable Key', displayOrder: 1 },
      { name: 'Webhook Secret', displayOrder: 2 },
    ],
  },
]

export async function seedCredentialPresets(): Promise<void> {
  console.log('[seed] Seeding credential presets...')

  for (const service of PRESET_SERVICES) {
    const serviceId = createId()

    await db
      .insert(credentialServicePresets)
      .values({
        id: serviceId,
        name: service.name,
        iconUrl: service.iconUrl ?? null,
        integrationType: service.integrationType ?? null,
        displayOrder: service.displayOrder,
      })
      .onConflictDoNothing({ target: credentialServicePresets.name })

    // Re-fetch the actual ID (may differ if already existed)
    const existing = await db.query.credentialServicePresets.findFirst({
      where: (t, { eq }) => eq(t.name, service.name),
    })
    if (!existing) continue

    for (const keyType of service.keyTypes) {
      await db
        .insert(credentialKeyTypePresets)
        .values({
          id: createId(),
          servicePresetId: existing.id,
          name: keyType.name,
          displayOrder: keyType.displayOrder,
        })
        .onConflictDoNothing()
    }
  }

  console.log('[seed] Credential presets seeded.')
}
