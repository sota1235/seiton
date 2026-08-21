import { describe, it, expect } from 'vitest'
import { extractServiceAccountKeyId } from './gcp-config'

describe('extractServiceAccountKeyId', () => {
  it('SA キー JSON から private_key_id 全文を取り出す', () => {
    const json = JSON.stringify({
      type: 'service_account',
      private_key_id: 'abcdef0123456789abcdef0123456789abcdef01',
      client_email: 'sa@project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n',
    })
    expect(extractServiceAccountKeyId(json)).toBe('abcdef0123456789abcdef0123456789abcdef01')
  })

  it('private_key_id がない場合は null', () => {
    expect(extractServiceAccountKeyId(JSON.stringify({ client_email: 'a@b' }))).toBeNull()
    expect(extractServiceAccountKeyId(JSON.stringify({ private_key_id: '' }))).toBeNull()
  })

  it('JSON でない入力は null', () => {
    expect(extractServiceAccountKeyId('not json')).toBeNull()
  })
})
