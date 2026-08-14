import { runSeeds } from './index'

runSeeds()
  .then(() => {
    process.exit(0)
  })
  .catch((err) => {
    console.error('[seed] Seed failed:', err)
    process.exit(1)
  })
