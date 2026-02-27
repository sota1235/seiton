import { describe, it, expect } from 'vitest'
import { evaluateCondition, type NhiContext } from './engine'

const baseCtx: NhiContext = {
  permissions: null,
  lastRotatedAt: null,
  sensitivityLevel: null,
  substanceLinked: true,
  substanceStatus: null,
}

describe('evaluateCondition', () => {
  describe('field: permission', () => {
    it('permissions が roles/owner を含む場合、contains 条件が成立する', () => {
      const ctx = { ...baseCtx, permissions: 'roles/owner,roles/viewer' }
      expect(evaluateCondition({ field: 'permission', operator: 'contains', value: 'roles/owner' }, ctx)).toBe(true)
    })

    it('permissions が roles/owner を含まない場合、contains 条件が成立しない', () => {
      const ctx = { ...baseCtx, permissions: 'roles/viewer' }
      expect(evaluateCondition({ field: 'permission', operator: 'contains', value: 'roles/owner' }, ctx)).toBe(false)
    })

    it('permissions が null の場合、contains 条件が成立しない', () => {
      const ctx = { ...baseCtx, permissions: null }
      expect(evaluateCondition({ field: 'permission', operator: 'contains', value: 'roles/owner' }, ctx)).toBe(false)
    })
  })

  describe('field: days_since_rotation', () => {
    it('last_rotated_at が null の場合、greater_than 条件が成立する', () => {
      const ctx = { ...baseCtx, lastRotatedAt: null }
      expect(evaluateCondition({ field: 'days_since_rotation', operator: 'greater_than', value: 90 }, ctx)).toBe(true)
    })

    it('ローテーションから 91 日経過している場合、greater_than 90 が成立する', () => {
      const rotatedAt = new Date()
      rotatedAt.setDate(rotatedAt.getDate() - 91)
      const ctx = { ...baseCtx, lastRotatedAt: rotatedAt }
      expect(evaluateCondition({ field: 'days_since_rotation', operator: 'greater_than', value: 90 }, ctx)).toBe(true)
    })

    it('ローテーションから 30 日しか経過していない場合、greater_than 90 が成立しない', () => {
      const rotatedAt = new Date()
      rotatedAt.setDate(rotatedAt.getDate() - 30)
      const ctx = { ...baseCtx, lastRotatedAt: rotatedAt }
      expect(evaluateCondition({ field: 'days_since_rotation', operator: 'greater_than', value: 90 }, ctx)).toBe(false)
    })
  })

  describe('field: substance_linked', () => {
    it('substanceLinked が false の場合、equals false が成立する', () => {
      const ctx = { ...baseCtx, substanceLinked: false }
      expect(evaluateCondition({ field: 'substance_linked', operator: 'equals', value: false }, ctx)).toBe(true)
    })

    it('substanceLinked が true の場合、equals false が成立しない', () => {
      const ctx = { ...baseCtx, substanceLinked: true }
      expect(evaluateCondition({ field: 'substance_linked', operator: 'equals', value: false }, ctx)).toBe(false)
    })
  })

  describe('field: sensitivity_level', () => {
    it('sensitivityLevel が critical の場合、equals critical が成立する', () => {
      const ctx = { ...baseCtx, sensitivityLevel: 'critical' }
      expect(evaluateCondition({ field: 'sensitivity_level', operator: 'equals', value: 'critical' }, ctx)).toBe(true)
    })

    it('sensitivityLevel が high の場合、equals critical が成立しない', () => {
      const ctx = { ...baseCtx, sensitivityLevel: 'high' }
      expect(evaluateCondition({ field: 'sensitivity_level', operator: 'equals', value: 'critical' }, ctx)).toBe(false)
    })
  })

  describe('field: key_status', () => {
    it('substanceStatus が inactive の場合、equals inactive が成立する', () => {
      const ctx = { ...baseCtx, substanceStatus: 'inactive' }
      expect(evaluateCondition({ field: 'key_status', operator: 'equals', value: 'inactive' }, ctx)).toBe(true)
    })

    it('substanceStatus が active の場合、equals inactive が成立しない', () => {
      const ctx = { ...baseCtx, substanceStatus: 'active' }
      expect(evaluateCondition({ field: 'key_status', operator: 'equals', value: 'inactive' }, ctx)).toBe(false)
    })
  })

  describe('未知のフィールド', () => {
    it('未知のフィールドを指定した場合、false を返す', () => {
      expect(evaluateCondition({ field: 'unknown_field', operator: 'equals', value: 'x' }, baseCtx)).toBe(false)
    })
  })
})
