'use client'

import {
  API_TOKEN_DEFAULT_EXPIRES_IN_DAYS,
  API_TOKEN_MAX_EXPIRES_IN_DAYS,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
  type ApiTokenScope,
} from '@seiton/shared'

export type ApiTokenInput = { name: string; scope: ApiTokenScope; expiresInDays: number }

export const INITIAL_API_TOKEN_INPUT: ApiTokenInput = {
  name: '',
  scope: 'read',
  expiresInDays: API_TOKEN_DEFAULT_EXPIRES_IN_DAYS,
}

export const API_TOKEN_SCOPE_LABELS: Record<ApiTokenScope, string> = {
  read: '読み取りのみ',
  write: '読み取りと書き込み',
}

const EXPIRES_IN_DAYS_OPTIONS = [30, API_TOKEN_DEFAULT_EXPIRES_IN_DAYS, 180, API_TOKEN_MAX_EXPIRES_IN_DAYS]
const FIELD_CLASS = 'w-full text-sm border rounded-md px-3 py-1.5 bg-white text-gray-700'
const LABEL_CLASS = 'block text-sm font-medium text-gray-700 mb-1'

export type ApiTokenFieldsProps = {
  value: ApiTokenInput
  onChange: (value: ApiTokenInput) => void
}

/** API トークンの名前・スコープ・有効期限の入力欄。設定画面での発行と CLI の承認画面で共用する */
export function ApiTokenFields({ value, onChange }: ApiTokenFieldsProps) {
  return (
    <>
      <div>
        <label htmlFor="api-token-name" className={LABEL_CLASS}>名前</label>
        <input
          id="api-token-name"
          type="text"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          placeholder="例: claude-code on macbook"
          className={FIELD_CLASS}
          maxLength={API_TOKEN_NAME_MAX_LENGTH}
        />
      </div>
      <div>
        <label htmlFor="api-token-scope" className={LABEL_CLASS}>スコープ</label>
        <select
          id="api-token-scope"
          value={value.scope}
          onChange={(e) => onChange({ ...value, scope: e.target.value as ApiTokenScope })}
          className={FIELD_CLASS}
        >
          {API_TOKEN_SCOPES.map((s) => (
            <option key={s} value={s}>{API_TOKEN_SCOPE_LABELS[s]}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="api-token-expires" className={LABEL_CLASS}>有効期限</label>
        <select
          id="api-token-expires"
          value={value.expiresInDays}
          onChange={(e) => onChange({ ...value, expiresInDays: Number(e.target.value) })}
          className={FIELD_CLASS}
        >
          {EXPIRES_IN_DAYS_OPTIONS.map((days) => (
            <option key={days} value={days}>{days} 日</option>
          ))}
        </select>
      </div>
    </>
  )
}
