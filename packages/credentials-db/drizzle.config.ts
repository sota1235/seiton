import { config } from 'dotenv'
import type { Config } from 'drizzle-kit'

config({ path: '../../.env' })

export default {
  schema: './src/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env['CREDENTIALS_DB_URL']!,
  },
} satisfies Config
