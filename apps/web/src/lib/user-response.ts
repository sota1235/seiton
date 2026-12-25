import type { UserRole } from '@seiton/shared'

/**
 * ユーザーを変更する API が返すユーザーの形。
 * users の行をそのまま返すと内部の列（session_version など）まで出るため、画面が使う項目に絞る
 */
export function toUserResponse(user: {
  id: string
  name: string
  email: string
  role: UserRole
  deactivatedAt: Date | null
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    deactivatedAt: user.deactivatedAt,
  }
}
