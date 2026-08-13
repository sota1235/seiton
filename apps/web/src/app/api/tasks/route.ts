import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-auth'
import {
  getUnlinkedTasks,
  getRotationDueTasks,
  getNoteUnattachedTasks,
  type TaskItem,
} from './task-queries'

const querySchema = z.object({
  type: z.enum(['all', 'unlinked', 'rotation_due', 'note_unattached']).default('all'),
  myTask: z.enum(['true', 'false']).optional(),
})

export const GET = withAuth(async (req: NextRequest, _ctx, { organizationId, userId }) => {
  const url = new URL(req.url)
  const parsed = querySchema.safeParse({
    type: url.searchParams.get('type') ?? undefined,
    myTask: url.searchParams.get('myTask') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { type, myTask } = parsed.data
  const filterUserId = myTask === 'true' ? userId : undefined

  // 常に全タイプを取得（counts 用）
  const [allUnlinked, allRotationDue, allNoteUnattached] = await Promise.all([
    getUnlinkedTasks(organizationId, filterUserId),
    getRotationDueTasks(organizationId, filterUserId),
    getNoteUnattachedTasks(organizationId, filterUserId),
  ])

  let tasks: TaskItem[]
  if (type === 'unlinked') {
    tasks = allUnlinked
  } else if (type === 'rotation_due') {
    tasks = allRotationDue
  } else if (type === 'note_unattached') {
    tasks = allNoteUnattached
  } else {
    tasks = [...allUnlinked, ...allRotationDue, ...allNoteUnattached]
  }

  return NextResponse.json({
    tasks,
    counts: {
      all: allUnlinked.length + allRotationDue.length + allNoteUnattached.length,
      unlinked: allUnlinked.length,
      rotation_due: allRotationDue.length,
      note_unattached: allNoteUnattached.length,
    },
  })
})
