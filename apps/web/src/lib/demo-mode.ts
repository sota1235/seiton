import type { Session } from 'next-auth'
import { DEMO_ORGANIZATION, DEMO_USER } from '@seiton/shared/demo'

/**
 * 公開デモのモード（docs/specs/spec-demo.md）。
 * ログインなしで全員を同じデモユーザーとして扱い、変更はすべて拒否する。
 */
export function isDemoMode(): boolean {
  return process.env['DEMO_MODE'] === 'true'
}

export const DEMO_READ_ONLY_MESSAGE = 'デモ環境のため、変更は保存できません'
export const DEMO_NO_EXTERNAL_MESSAGE = 'デモ環境のため、外部サービスには接続できません'

/** 誰が開いても同じセッション。組織が固定なので、デモの組織がない DB では何も見えない */
export function demoSession(): Session {
  return {
    user: { ...DEMO_USER, organizationId: DEMO_ORGANIZATION.id },
    // デモのセッションに期限はない。型が求めるため、十分先の日時を入れる
    expires: '9999-12-31T00:00:00.000Z',
  }
}

/** 変更しなくても外部サービスを呼ぶ、またはデモで使わない API */
const BLOCKED_API_PREFIXES = ['/api/teams/sync-github', '/api/internal/']

export type DemoDecision =
  | { type: 'allow' }
  | { type: 'reject'; message: string }
  | { type: 'redirect'; path: string }

/**
 * デモモードのリクエストを通すか。API ごとの書き漏らしを防ぐため、読み取り以外は入口で一律に拒否する。
 * リクエストの本文は読まない（実際の認証情報を入力されても、受け取らずに捨てる）
 */
export function decideDemoRequest(method: string, pathname: string): DemoDecision {
  if (method !== 'GET' && method !== 'HEAD') return { type: 'reject', message: DEMO_READ_ONLY_MESSAGE }
  if (BLOCKED_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return { type: 'reject', message: DEMO_NO_EXTERNAL_MESSAGE }
  }
  if (pathname === '/login') return { type: 'redirect', path: '/inbox' }
  return { type: 'allow' }
}

/** デモの環境に置いてはいけない設定。あると、外部サービスや実際のデータに触れる余地ができる */
const FORBIDDEN_ENV = [
  'SLACK_BOT_TOKEN',
  'GITHUB_APP_PRIVATE_KEY',
  'GCP_AGENTS_PROJECT_ID',
  'CREDENTIAL_ENCRYPTION_KEY',
  'INTERNAL_API_SECRET',
  'GOOGLE_CLIENT_SECRET',
] as const

/**
 * デモモードで起動してよい環境でなければ、理由を返す。
 * 実際の環境で誤って DEMO_MODE を有効にしたときに、起動させないための確認
 */
export function findDemoModeProblem(
  organizationIds: string[],
  env: Record<string, string | undefined> = process.env,
): string | null {
  const forbidden = FORBIDDEN_ENV.filter((name) => env[name])
  if (forbidden.length > 0) return `デモに不要な設定があります: ${forbidden.join(', ')}`
  if (organizationIds.length !== 1 || organizationIds[0] !== DEMO_ORGANIZATION.id) {
    return '接続先の DB がデモ用ではありません（デモの組織だけがある DB で起動してください）'
  }
  return null
}
