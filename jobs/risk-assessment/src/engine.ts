/**
 * ポリシー条件の評価エンジン
 *
 * 仕様 (spec-jobs.md §3.5):
 *   field      | 対象データ
 *   -----------|----------------------------
 *   permission | substance.permissions (文字列)
 *   days_since_rotation | today - substance.last_rotated_at
 *   sensitivity_level   | substance.sensitivity_level
 *   substance_linked    | nhi_links の存在有無
 *   key_status          | substance.status
 */

export type PolicyCondition = {
  field: string
  operator: string
  value: unknown
}

export type NhiContext = {
  permissions?: string | null
  lastRotatedAt?: Date | null
  sensitivityLevel?: string | null
  substanceLinked: boolean
  substanceStatus?: string | null
}

/**
 * ポリシー条件を NHI コンテキストに対して評価する。
 * 条件が成立（違反）した場合 true を返す。
 */
export function evaluateCondition(condition: PolicyCondition, ctx: NhiContext): boolean {
  const { field, operator, value } = condition

  switch (field) {
    case 'permission': {
      const permissions = ctx.permissions ?? ''
      if (operator === 'contains') {
        return permissions.includes(String(value))
      }
      if (operator === 'equals') {
        return permissions === String(value)
      }
      return false
    }

    case 'days_since_rotation': {
      if (!ctx.lastRotatedAt) {
        // ローテーション履歴がない場合は条件成立とみなす
        return true
      }
      const today = new Date()
      const diffMs = today.getTime() - ctx.lastRotatedAt.getTime()
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
      if (operator === 'greater_than') return diffDays > Number(value)
      if (operator === 'less_than') return diffDays < Number(value)
      if (operator === 'equals') return diffDays === Number(value)
      return false
    }

    case 'sensitivity_level': {
      const level = ctx.sensitivityLevel ?? ''
      if (operator === 'equals') return level === String(value)
      return false
    }

    case 'substance_linked': {
      if (operator === 'equals') return ctx.substanceLinked === Boolean(value)
      return false
    }

    case 'key_status': {
      const status = ctx.substanceStatus ?? ''
      if (operator === 'equals') return status === String(value)
      return false
    }

    default:
      return false
  }
}
