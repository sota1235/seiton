import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityCredentials, auditLogs, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { withApiTokenNames } from '@/lib/audit-log-token-names'
import { idSchema } from '@/lib/schemas'
import { paginateInMemory, parsePageQuery } from '@/lib/pagination'

const paramsSchema = z.object({ credentialId: idSchema })

export const GET = withAuth({ params: paramsSchema }, async ({ organizationId, params, req }) => {
  const { credentialId } = params

  const pageQuery = parsePageQuery(req)
  if (pageQuery instanceof NextResponse) return pageQuery

  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, credentialId),
      eq(identityCredentials.organizationId, organizationId),
    ),
  })

  if (!credential) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  // OR句を避けるため、2つのクエリに分けて結合する
  const [credentialLogs, linkLogs] = await Promise.all([
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_CREDENTIAL),
        eq(auditLogs.resourceId, credentialId),
      ),
      orderBy: [desc(auditLogs.createdAt)],
    }),
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.NHI_LINK),
        sql`(${auditLogs.before}->>'credentialId' = ${credentialId} OR ${auditLogs.after}->>'credentialId' = ${credentialId})`,
      ),
      orderBy: [desc(auditLogs.createdAt)],
    }),
  ])
  const allLogs = [...credentialLogs, ...linkLogs]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const { items: logs, pagination } = paginateInMemory(allLogs, pageQuery)

  return NextResponse.json({ logs: await withApiTokenNames(organizationId, logs), pagination })
})
