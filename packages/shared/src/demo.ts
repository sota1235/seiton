/**
 * 公開デモ（docs/specs/spec-demo.md）で使う固定値。
 *
 * デモの組織とユーザーはデモデータ（packages/db/src/seeds/demo）が作り、
 * web のデモモードはこの ID のユーザーとして表示する。
 */
export const DEMO_ORGANIZATION = {
  id: 'demo-org',
  name: 'サンプルストア',
} as const

/** 閲覧者が割り当てられるユーザー。スキャン履歴など admin だけの画面も見せるため admin にする */
export const DEMO_USER = {
  id: 'demo-user-demo',
  name: 'デモユーザー',
  email: 'demo@example.com',
  role: 'admin',
} as const
