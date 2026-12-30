import type { IssueSubject } from '@seiton/db'
import type { TaskItem } from './components/task-row'

/** 台帳の Credential / Location。一覧からの操作は、行ではなくこの単位で行う */
export type TaskSubject = IssueSubject

export type TaskTarget = {
  key: string
  subject: TaskSubject
  /** この対象の行。1 つの Credential に複数の要対応があれば、行も複数になる */
  tasks: TaskItem[]
}

export const subjectKey = ({ type, id }: TaskSubject) => `${type}:${id}`

/** タスクが指す対象。台帳にない漏洩したキーには、対象がない */
export function taskSubject(task: TaskItem): TaskSubject | null {
  if ('entity' in task) return { type: task.entity, id: task.entityId }
  if ('locationId' in task) return { type: 'location', id: task.locationId }
  if ('credentialId' in task) return { type: 'credential', id: task.credentialId }
  return null
}

/** 表示中の行を、対象ごとにまとめる。同じ対象の行は一緒に選ばれ、1 件と数える */
export function groupTaskTargets(tasks: readonly TaskItem[]): Map<string, TaskTarget> {
  const targets = new Map<string, TaskTarget>()
  for (const task of tasks) {
    const subject = taskSubject(task)
    if (!subject) continue
    const key = subjectKey(subject)
    const target = targets.get(key)
    if (target) target.tasks.push(task)
    else targets.set(key, { key, subject, tasks: [task] })
  }
  return targets
}
