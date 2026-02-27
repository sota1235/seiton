import { seedBaselinePolicies } from './baseline-policies'

async function main(): Promise<void> {
  console.log('[seed] Starting seed...')
  await seedBaselinePolicies()
  console.log('[seed] Done.')
  process.exit(0)
}

main().catch((err) => {
  console.error('[seed] Seed failed:', err)
  process.exit(1)
})
