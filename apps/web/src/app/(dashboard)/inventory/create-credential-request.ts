import { toManualPermissions } from '@seiton/shared'
import { apiErrorMessage } from '@/lib/api-error'
import type { CreateCredentialFormData } from './components/create-credential-dialog'

export type CreateCredentialResult = { ok: true; credentialId: string } | { ok: false; error: string }

/** 「Credential を追加」のフォームの内容で Credential を作成する */
export async function requestCreateCredential(data: CreateCredentialFormData): Promise<CreateCredentialResult> {
  try {
    const res = await fetch('/api/inventory/credentials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serviceId: data.serviceId,
        keyTypeId: data.keyTypeId,
        name: data.name.trim() || undefined,
        purpose: data.purpose || undefined,
        permissions: toManualPermissions(data.permissions),
        ownerTeamId: data.ownerTeamId || undefined,
        sensitivityLevel: data.sensitivityLevel || undefined,
        rotationPeriodDays: data.rotationPeriodDays ? Number(data.rotationPeriodDays) : undefined,
        identifierHint: data.identifierHint || undefined,
        // 未確定（ユーザー一覧の取得前・取得失敗）のときは送らず、作成者を管理者にする
        adminUserIds: data.adminUserIds,
      }),
    })
    if (!res.ok) return { ok: false, error: await apiErrorMessage(res, '追加に失敗しました。') }
    const { credential } = (await res.json()) as { credential: { id: string } }
    return { ok: true, credentialId: credential.id }
  } catch (err) {
    console.error(err)
    return { ok: false, error: '追加に失敗しました。通信環境を確認して再度お試しください。' }
  }
}
