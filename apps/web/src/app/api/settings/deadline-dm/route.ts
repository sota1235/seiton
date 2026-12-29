import { NextResponse } from 'next/server'
import { z } from 'zod'
import { updateDeadlineDm } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const bodySchema = z.object({ enabled: z.boolean() })

/** 期限が近い・過ぎた Credential を、その管理者に Slack の DM で送るかを切り替える */
export const PUT = withAuth(
  { sessionOnly: true, permission: ['settings', 'update'], body: bodySchema },
  async ({ organizationId, actor, body }) => {
    await updateDeadlineDm({ organizationId, actor, enabled: body.enabled })
    return NextResponse.json({ enabled: body.enabled })
  },
)
