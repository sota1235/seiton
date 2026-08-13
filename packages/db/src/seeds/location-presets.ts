import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { LOCATION_TYPE_KEYS } from '../location-type-keys'
import { locationServicePresets } from '../schema/location-service-presets'
import { locationTypePresets } from '../schema/location-type-presets'

type PresetDefinition = {
  name: string
  integrationType?: string
  displayOrder: number
  types: { name: string; key: string; displayOrder: number }[]
}

// key はスキャナが書き込む location 種別の機械可読キー（正本は LOCATION_TYPE_KEYS）
const PRESET_SERVICES: PresetDefinition[] = [
  {
    name: 'GitHub',
    integrationType: 'github',
    displayOrder: 0,
    types: [
      { name: 'Repository Secret', key: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, displayOrder: 0 },
      { name: 'Organization Secret', key: LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, displayOrder: 1 },
      { name: 'Environment Secret', key: LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, displayOrder: 2 },
      { name: 'Repository', key: LOCATION_TYPE_KEYS.GITHUB_REPO, displayOrder: 3 },
    ],
  },
  {
    name: 'Google Cloud',
    integrationType: 'gcp',
    displayOrder: 1,
    types: [
      { name: 'Secret Manager', key: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, displayOrder: 0 },
      { name: 'Service Account Key', key: LOCATION_TYPE_KEYS.GCP_SA_KEY, displayOrder: 1 },
    ],
  },
  {
    name: 'AWS',
    integrationType: 'aws',
    displayOrder: 2,
    types: [
      { name: 'IAM Access Key', key: LOCATION_TYPE_KEYS.AWS_IAM_KEY, displayOrder: 0 },
      { name: 'Secrets Manager', key: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, displayOrder: 1 },
    ],
  },
]

export async function seedLocationPresets(): Promise<void> {
  console.log('[seed] Seeding location presets...')

  for (const service of PRESET_SERVICES) {
    await db
      .insert(locationServicePresets)
      .values({
        id: createId(),
        name: service.name,
        integrationType: service.integrationType ?? null,
        displayOrder: service.displayOrder,
      })
      .onConflictDoNothing({ target: locationServicePresets.name })

    // Re-fetch the actual ID (may differ if already existed)
    const existing = await db.query.locationServicePresets.findFirst({
      where: (t, { eq }) => eq(t.name, service.name),
    })
    if (!existing) continue

    for (const type of service.types) {
      await db
        .insert(locationTypePresets)
        .values({
          id: createId(),
          servicePresetId: existing.id,
          name: type.name,
          key: type.key,
          displayOrder: type.displayOrder,
        })
        .onConflictDoNothing()
    }
  }

  console.log('[seed] Location presets seeded.')
}
