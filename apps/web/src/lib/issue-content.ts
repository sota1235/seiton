import type { IssueSubject, IssueTask } from '@seiton/db'
import { issueMarker } from '@seiton/github-issues'
import { TASK_TYPE_LABELS } from './task-types'

/**
 * 外部の Issue のタイトルと本文（docs/specs/spec-issue-tracker.md §6）。
 *
 * identifier_hint・raw_metadata・メールアドレス・メモは載せない。
 * 名前や識別子は外部サービスから取り込んだ値なので、必ず escape してから入れること
 */

/** Issue のタイトルは 256 文字まで。前後の定型文の分を残す */
const TITLE_NAME_MAX_LENGTH = 180

const DAY_MS = 24 * 60 * 60 * 1000

function toSingleLine(value: string): string {
  // 改行を含む制御文字をまとめて空白にする
  return value.replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, ' ').trim()
}

/** インラインコードにして、メンション・リンク・HTML として解釈されないようにする */
export function inlineCode(value: string): string {
  const text = toSingleLine(value)
  if (text === '') return '（空）'
  const longestRun = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length))
  const fence = '`'.repeat(longestRun + 1)
  // 値の端がバッククォートだと区切りとつながるため、空白を挟む（表示では取り除かれる）
  const pad = longestRun > 0 ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

/** タイトルでは Markdown を使えないため、@ の直後にゼロ幅スペースを入れてメンションにしない */
function titleText(value: string): string {
  const characters = [...toSingleLine(value)]
  const text = characters.length > TITLE_NAME_MAX_LENGTH
    ? `${characters.slice(0, TITLE_NAME_MAX_LENGTH - 1).join('')}…`
    : characters.join('')
  return text.replaceAll('@', '@\u200b')
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

/** タスクの期限。期限のない種別では空 */
function taskDeadlines(task: IssueTask): string[] {
  switch (task.taskType) {
    case 'expired':
      return task.issuerExpiresAt ? [`有効期限: ${formatDate(task.issuerExpiresAt)}`] : []
    case 'expiring_soon':
      return [
        ...(task.issuerExpiresAt ? [`有効期限: ${formatDate(task.issuerExpiresAt)}`] : []),
        ...(task.rotationDueAt ? [`次のローテーション: ${formatDate(task.rotationDueAt)}`] : []),
      ]
    case 'rotation_due': {
      const from = task.lastRotatedAt ?? task.createdAt
      return [`ローテーションの期日: ${formatDate(new Date(from.getTime() + task.rotationPeriodDays * DAY_MS))}`]
    }
    default:
      return []
  }
}

/** 対象の名前と、サービス・種別。名前のない Credential は、サービスと種別を名前の代わりにする。
 * 名前を付けた Location は、設置先で探せるよう識別子も返す */
function describeSubject(task: IssueTask): { name: string | null; type: string; identifier?: string | null } {
  if ('entity' in task) {
    return task.detail === null
      ? { name: null, type: task.displayName }
      : { name: task.displayName, type: task.detail, identifier: task.identifier }
  }
  if ('locationId' in task) {
    return {
      name: task.locationName ?? task.identifier,
      type: `${task.serviceName} / ${task.typeName}`,
      identifier: task.locationName === null ? null : task.identifier,
    }
  }
  return { name: task.credentialName, type: `${task.serviceName} / ${task.keyTypeName}` }
}

export function buildIssueContent(params: {
  linkId: string
  subject: IssueSubject
  /** 対象に今あるタスク。1 件以上 */
  tasks: IssueTask[]
  /** 末尾のスラッシュを除いた seiton の URL */
  webUrl: string
}): { title: string; body: string } {
  const { linkId, subject, tasks, webUrl } = params
  // 切断済み連携由来のタスクは種別の表記が粗いことがあるため、ほかのタスクがあればそちらから名前を取る
  const source = tasks.find((task) => task.taskType !== 'integration_disconnected') ?? tasks[0]!
  const { name, type, identifier } = describeSubject(source)
  const subjectLabel = subject.type === 'credential' ? 'Credential' : 'Location'
  const path = subject.type === 'credential' ? `/inventory/credentials/${subject.id}` : `/inventory/${subject.id}`

  const body = [
    'seiton で対応が必要と判定されました。',
    '',
    ...(name === null ? [] : [`- ${subjectLabel}: ${inlineCode(name)}`]),
    ...(identifier ? [`- 識別子: ${inlineCode(identifier)}`] : []),
    `- サービスと種別: ${inlineCode(type)}`,
    '',
    '**対応が必要な理由**',
    '',
    ...tasks.map((task) => {
      const deadlines = taskDeadlines(task)
      return `- ${TASK_TYPE_LABELS[task.taskType]}${deadlines.length > 0 ? `（${deadlines.join('、')}）` : ''}`
    }),
    '',
    `この内容は Issue を作成した時点のものです。[seiton で最新の状態を確認する](${webUrl}${path})`,
    '',
    issueMarker(linkId),
  ].join('\n')

  return { title: `[seiton] ${titleText(name ?? type)} の対応`, body }
}
