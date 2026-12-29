import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  LEAK_IMPORT_MAX_FINDINGS,
  LEAK_KEY_KINDS,
  LEAK_PATH_MAX_LENGTH,
  LEAK_SOURCES,
  isLeakIdentifier,
  isLeakRepository,
  isLeakRepositoryHost,
  normalizeLeakRepository,
} from '@seiton/shared'
import { importLeakFindings } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

// 余分な項目も拒否する。スキャナのレポートをそのまま送る誤りに、気づけるようにするため
const findingSchema = z
  .object({
    kind: z.enum(LEAK_KEY_KINDS),
    identifier: z.string().max(50),
    repository: z.string().transform(normalizeLeakRepository).refine(isLeakRepository, 'repository must look like owner/repo'),
    // 0.1.0 以前の CLI は送らない
    repositoryHost: z.string().refine(isLeakRepositoryHost, 'repositoryHost must be a host name').optional(),
    // PostgreSQL は NUL 文字を保存できない
    path: z.string().min(1).max(LEAK_PATH_MAX_LENGTH).refine((value) => !value.includes('\0'), 'path is invalid'),
    line: z.number().int().positive().max(2_147_483_647),
    commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, 'commitSha must be a full commit hash'),
  })
  .strict()
  .refine(({ kind, identifier }) => isLeakIdentifier(kind, identifier), {
    path: ['identifier'],
    message: 'identifier is not a key ID of this kind. Never send the key itself',
  })

const bodySchema = z
  .object({
    source: z.enum(LEAK_SOURCES),
    findings: z.array(findingSchema).min(1).max(LEAK_IMPORT_MAX_FINDINGS),
  })
  .strict()

/** 漏洩したキーの場所を取り込む（docs/specs/spec-leak-matching.md §2）。キーの値は受け取らない */
export const POST = withAuth(
  { permission: ['inventory', 'create'], tokenScope: 'leak_import', body: bodySchema },
  async ({ organizationId, actor, token, body }) => {
    const result = await importLeakFindings({ organizationId, actor, ...body })
    // 取り込み専用のトークンが漏れても、キーが台帳にあるかを調べられないようにする。
    // CLI 0.2.0 は keys がないと異常終了するため、省かずに空で返す
    return NextResponse.json(token?.scope === 'leak_import' ? { ...result, keys: [] } : result)
  },
)
