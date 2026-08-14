import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { LOCATION_TYPE_KEYS } from '../location-type-keys'
import { servicePresets } from '../schema/service-presets'
import { credentialKeyTypePresets } from '../schema/credential-key-type-presets'
import { locationTypePresets } from '../schema/location-type-presets'

type PresetDefinition = {
  name: string
  iconUrl?: string
  integrationType?: string
  displayOrder: number
  keyTypes: { name: string; displayOrder: number }[]
  // key はスキャナが書き込む location 種別の機械可読キー（正本は LOCATION_TYPE_KEYS）
  locationTypes: { name: string; key: string; displayOrder: number }[]
}

// Credential / Location 共通のサービスプリセットカタログ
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
    locationTypes: [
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
    keyTypes: [
      { name: 'Service Account Key', displayOrder: 0 },
      { name: 'API Key', displayOrder: 1 },
    ],
    locationTypes: [
      { name: 'Secret Manager', key: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, displayOrder: 0 },
    ],
  },
  {
    name: 'AWS',
    integrationType: 'aws',
    displayOrder: 2,
    keyTypes: [
      { name: 'IAM Access Key', displayOrder: 0 },
    ],
    locationTypes: [
      { name: 'Secrets Manager', key: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, displayOrder: 0 },
    ],
  },
  {
    name: 'Slack',
    displayOrder: 3,
    keyTypes: [
      { name: 'Bot Token', displayOrder: 0 },
      { name: 'User Token', displayOrder: 1 },
      { name: 'Webhook URL', displayOrder: 2 },
      { name: 'App-Level Token', displayOrder: 3 },
    ],
    locationTypes: [],
  },
  {
    name: 'Stripe',
    displayOrder: 4,
    keyTypes: [
      { name: 'Secret Key', displayOrder: 0 },
      { name: 'Publishable Key', displayOrder: 1 },
      { name: 'Webhook Secret', displayOrder: 2 },
    ],
    locationTypes: [],
  },
  {
    name: 'Cloudflare',
    displayOrder: 5,
    keyTypes: [
      { name: 'API Token', displayOrder: 0 },
      { name: 'Account API Token', displayOrder: 1 },
      { name: 'Global API Key', displayOrder: 2 },
      { name: 'Origin CA Key', displayOrder: 3 },
    ],
    locationTypes: [
      { name: 'Workers Secret', key: LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET, displayOrder: 0 },
      { name: 'Secrets Store', key: LOCATION_TYPE_KEYS.CLOUDFLARE_SECRETS_STORE, displayOrder: 1 },
      { name: 'Pages Secret', key: LOCATION_TYPE_KEYS.CLOUDFLARE_PAGES_SECRET, displayOrder: 2 },
    ],
  },
  {
    name: 'Claude',
    displayOrder: 6,
    keyTypes: [
      { name: 'API Key', displayOrder: 0 },
      { name: 'Admin API Key', displayOrder: 1 },
    ],
    locationTypes: [],
  },
  {
    name: '1Password',
    displayOrder: 7,
    keyTypes: [
      { name: 'Service Account Token', displayOrder: 0 },
      { name: 'Connect Token', displayOrder: 1 },
      { name: 'Events API Token', displayOrder: 2 },
    ],
    locationTypes: [],
  },
  {
    name: 'Notion',
    displayOrder: 8,
    keyTypes: [
      { name: 'Internal Integration Secret', displayOrder: 0 },
      { name: 'OAuth Access Token', displayOrder: 1 },
    ],
    locationTypes: [],
  },
]

export async function seedServicePresets(): Promise<void> {
  console.log('[seed] Seeding service presets...')

  for (const service of PRESET_SERVICES) {
    await db
      .insert(servicePresets)
      .values({
        id: createId(),
        name: service.name,
        iconUrl: service.iconUrl ?? null,
        integrationType: service.integrationType ?? null,
        displayOrder: service.displayOrder,
      })
      .onConflictDoNothing({ target: servicePresets.name })

    // Re-fetch the actual ID (may differ if already existed)
    const existing = await db.query.servicePresets.findFirst({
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

    for (const type of service.locationTypes) {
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

  console.log('[seed] Service presets seeded.')
}
