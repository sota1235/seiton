import { seedServicePresets } from './service-presets'

async function main(): Promise<void> {
  console.log('[seed] Starting seed...')
  await seedServicePresets()
  console.log('[seed] Done.')
  process.exit(0)
}

main().catch((err) => {
  console.error('[seed] Seed failed:', err)
  process.exit(1)
})
