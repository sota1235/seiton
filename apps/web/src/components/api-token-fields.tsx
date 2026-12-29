'use client'

import {
  API_TOKEN_DEFAULT_EXPIRES_IN_DAYS,
  API_TOKEN_MAX_EXPIRES_IN_DAYS,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
  type ApiTokenScope,
} from '@seiton/shared'
import { Field, Input, Select } from './ui/field'

export type ApiTokenInput = { name: string; scope: ApiTokenScope; expiresInDays: number }

export const INITIAL_API_TOKEN_INPUT: ApiTokenInput = {
  name: '',
  scope: 'read',
  expiresInDays: API_TOKEN_DEFAULT_EXPIRES_IN_DAYS,
}

export const API_TOKEN_SCOPE_LABELS: Record<ApiTokenScope, string> = {
  read: '読み取りのみ',
  write: '読み取りと書き込み',
  leak_import: '漏洩したキーの取り込みのみ',
}

const EXPIRES_IN_DAYS_OPTIONS = [30, API_TOKEN_DEFAULT_EXPIRES_IN_DAYS, 180, API_TOKEN_MAX_EXPIRES_IN_DAYS]

export type ApiTokenFieldsProps = {
  value: ApiTokenInput
  onChange: (value: ApiTokenInput) => void
  /** 選べるスコープ */
  scopes?: readonly ApiTokenScope[]
}

/** API トークンの名前・スコープ・有効期限の入力欄。設定画面での発行と CLI の承認画面で共用する */
export function ApiTokenFields({ value, onChange, scopes = API_TOKEN_SCOPES }: ApiTokenFieldsProps) {
  return (
    <>
      <Field htmlFor="api-token-name" label="名前">
        <Input
          id="api-token-name"
          type="text"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          placeholder="例: claude-code on macbook"
          maxLength={API_TOKEN_NAME_MAX_LENGTH}
        />
      </Field>
      <Field htmlFor="api-token-scope" label="スコープ">
        <Select
          id="api-token-scope"
          value={value.scope}
          onChange={(e) => onChange({ ...value, scope: e.target.value as ApiTokenScope })}
        >
          {scopes.map((s) => (
            <option key={s} value={s}>{API_TOKEN_SCOPE_LABELS[s]}</option>
          ))}
        </Select>
      </Field>
      <Field htmlFor="api-token-expires" label="有効期限">
        <Select
          id="api-token-expires"
          value={value.expiresInDays}
          onChange={(e) => onChange({ ...value, expiresInDays: Number(e.target.value) })}
        >
          {EXPIRES_IN_DAYS_OPTIONS.map((days) => (
            <option key={days} value={days}>{days} 日</option>
          ))}
        </Select>
      </Field>
    </>
  )
}
