import { z } from 'zod'

/** 再利用可能な userId スキーマ */
export const userIdSchema = z.string().min(1).max(100)
