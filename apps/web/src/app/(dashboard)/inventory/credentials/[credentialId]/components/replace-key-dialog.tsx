'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { CREDENTIAL_NAME_MAX_LENGTH } from '@seiton/shared'
import type { ReplacementInherit, ReplacementPreview } from '@seiton/db'
import { Dialog } from '@/components/dialog'
import { DocsLink } from '@/components/docs-link'
import { ErrorBanner } from '@/components/error-banner'
import { LoadingIndicator } from '@/components/loading-indicator'
import { Button } from '@/components/ui/button'
import { TextField } from '@/components/ui/field'
import { Tabs } from '@/components/ui/tabs'
import { apiErrorMessage } from '@/lib/api-error'
import { sensitivityLabel } from '@/lib/constants'
import {
  EMPTY_LINK_CANDIDATE_FILTERS,
  LinkCandidatePicker,
  type LinkCandidateFilters,
} from '../../../components/link-candidate-picker'

type Tab = 'existing' | 'new'

type Candidate = {
  id: string
  name: string | null
  identifierHint: string | null
}

/** 新しいキー。登録済みの Credential か、引き継ぎと同時に登録する内容 */
type Successor = { id: string } | { name: string; identifierHint: string }

const INHERIT_ALL: ReplacementInherit = {
  locations: true,
  owners: true,
  purpose: true,
  sensitivity: true,
  notes: true,
}

export type ReplaceKeyDialogProps = {
  open: boolean
  onClose: () => void
  /** 古いキー */
  credential: {
    id: string
    name?: string | null
    service: { id: string; name: string }
    keyType: { id: string; name: string }
    plannedAction?: string | null
  }
  /** 新しい Credential を登録できるか */
  canCreate: boolean
  onReplaced: (successorId: string) => void
}

/**
 * 古いキーの情報を新しいキーに引き継ぐ。新しいキーを選び、引き継ぐ内容を確かめてから実行する。
 * 呼び出し側は、開くたびに key を変えて再マウントする
 */
export function ReplaceKeyDialog({ open, onClose, credential, canCreate, onReplaced }: ReplaceKeyDialogProps) {
  const [tab, setTab] = useState<Tab>('existing')
  const [filters, setFilters] = useState<LinkCandidateFilters>(EMPTY_LINK_CANDIDATE_FILTERS)
  const [name, setName] = useState(credential.name ?? '')
  const [identifierHint, setIdentifierHint] = useState('')
  const [successor, setSuccessor] = useState<{ input: Successor; name: string | null; identifierHint: string | null } | null>(null)

  const typeName = `${credential.service.name} / ${credential.keyType.name}`
  const query = new URLSearchParams({
    serviceId: credential.service.id,
    keyTypeId: credential.keyType.id,
    successorFor: credential.id,
    order: 'desc',
  })

  if (successor) {
    return (
      <Dialog open={open} onClose={onClose} title="引き継ぐ内容を確認" className="max-w-lg">
        <ConfirmStep
          credential={credential}
          successor={successor.input}
          successorLabel={[successor.name || '名前未設定', successor.identifierHint].filter(Boolean).join(' ')}
          onBack={() => setSuccessor(null)}
          onReplaced={onReplaced}
        />
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onClose={onClose} title="新しいキーに引き継ぐ" className="max-w-lg">
      <div className="space-y-2 px-5 pb-3 pt-4 text-sm">
        <p>新しいキーを選んでください。{typeName} の Credential に引き継げます。</p>
        <DocsLink slug="inventory/replace-key" label="キーを入れ替える手順を見る" />
      </div>
      {canCreate && (
        <Tabs
          label="新しいキーの選び方"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'existing', label: '既存の Credential' },
            { value: 'new', label: '新しい Credential' },
          ]}
          className="px-2"
        />
      )}

      {tab === 'existing' ? (
        open && (
          <LinkCandidatePicker<Candidate>
            endpoint={`/api/inventory/credentials?${query}`}
            filters={filters}
            onFiltersChange={setFilters}
            searchPlaceholder="名前で検索..."
            itemLabel="Credential"
            emptyMessage={
              canCreate
                ? '引き継げる Credential がありません。「新しい Credential」から登録できます。'
                : '引き継げる Credential がありません。'
            }
            disabled={false}
            onSelect={({ id, name, identifierHint }) => setSuccessor({ input: { id }, name, identifierHint })}
            renderItem={(item) => (
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
                <span className="[overflow-wrap:anywhere]">{item.name ?? '名前未設定'}</span>
                {item.identifierHint && (
                  <span className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {item.identifierHint}
                  </span>
                )}
              </span>
            )}
          />
        )
      ) : (
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault()
            setSuccessor({ input: { name, identifierHint }, name: name.trim(), identifierHint })
          }}
        >
          <TextField
            label="名前"
            value={name}
            maxLength={CREDENTIAL_NAME_MAX_LENGTH}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="識別ヒント"
            value={identifierHint}
            maxLength={50}
            onChange={(e) => setIdentifierHint(e.target.value)}
            placeholder="例: abcd（末尾4文字）"
          />
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>キャンセル</Button>
            <Button type="submit" variant="primary">
              引き継ぐ内容を確認
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  )
}

type ConfirmStepProps = Pick<ReplaceKeyDialogProps, 'credential' | 'onReplaced'> & {
  successor: Successor
  /** 取り違えに気づけるよう、選んだキーを示す */
  successorLabel: string
  onBack: () => void
}

function ConfirmStep({ credential, successor, successorLabel, onBack, onReplaced }: ConfirmStepProps) {
  const [preview, setPreview] = useState<ReplacementPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [inherit, setInherit] = useState(INHERIT_ALL)
  const [planRevoke, setPlanRevoke] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const url = `/api/inventory/credentials/${credential.id}/replacement`
  const successorId = 'id' in successor ? successor.id : null

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const fallback = '引き継ぐ内容を取得できませんでした。戻って、もう一度お試しください。'
      try {
        const res = await fetch(successorId ? `${url}?successorId=${successorId}` : url, { signal: controller.signal })
        if (res.ok) setPreview((await res.json()).preview)
        else setError(await apiErrorMessage(res, fallback))
      } catch (err) {
        if (controller.signal.aborted) return
        console.error(err)
        setError(fallback)
      }
    }
    load()
    return () => controller.abort()
  }, [url, successorId])

  async function submit() {
    const fallback = '引き継ぎに失敗しました。通信環境を確認して再度お試しください。'
    setIsSubmitting(true)
    setError(null)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ successor, inherit, planRevoke }),
      })
      if (res.ok) {
        onReplaced((await res.json()).successorId)
        return
      }
      setError(await apiErrorMessage(res, fallback))
    } catch (err) {
      console.error(err)
      setError(fallback)
    }
    setIsSubmitting(false)
  }

  const item = (key: keyof ReplacementInherit, label: string, detail: ReactNode) => (
    <CheckItem
      label={label}
      checked={inherit[key]}
      onChange={(checked) => setInherit((current) => ({ ...current, [key]: checked }))}
    >
      {detail}
    </CheckItem>
  )

  return (
    <div className="space-y-4 p-5">
      {error && <ErrorBanner message={error} />}
      {!preview && !error && <LoadingIndicator className="py-8 text-sm text-muted-foreground" />}
      {preview && (
        <>
          <p className="text-sm [overflow-wrap:anywhere]">
            選んだ内容を、新しいキー「<span className="font-medium">{successorLabel}</span>」に引き継ぎます。古いキーの Location の紐付けは、そのまま残ります。
          </p>
          <ul className="divide-y border-y">
            {preview.locationCount > 0 && item('locations', 'Location', `${preview.locationCount} 件を紐付け`)}
            {(preview.adminNames.length > 0 || preview.ownerTeamName.after) &&
              item(
                'owners',
                '管理者とオーナーチーム',
                <>
                  {preview.adminNames.length > 0 && <p>{preview.adminNames.join('、')} を管理者に追加</p>}
                  {preview.ownerTeamName.after && (
                    <p>
                      オーナーチームを
                      <ChangeText {...preview.ownerTeamName} />
                    </p>
                  )}
                </>,
              )}
            {preview.purpose.after && item('purpose', '用途', <ChangeText {...preview.purpose} />)}
            {item(
              'sensitivity',
              '機密レベルとローテーション間隔',
              <>
                <p>
                  機密レベルを
                  <ChangeText
                    before={preview.sensitivityLevel.before && sensitivityLabel(preview.sensitivityLevel.before)}
                    after={sensitivityLabel(preview.sensitivityLevel.after ?? '')}
                  />
                </p>
                {preview.rotationPeriodDays.after && (
                  <p>
                    ローテーション間隔を
                    <ChangeText
                      before={preview.rotationPeriodDays.before && `${preview.rotationPeriodDays.before}日`}
                      after={`${preview.rotationPeriodDays.after}日`}
                    />
                  </p>
                )}
              </>,
            )}
            {preview.noteTitles.length > 0 && item('notes', 'ノート', `${preview.noteTitles.join('、')} に追加`)}
            {credential.plannedAction !== 'revoke' && (
              <CheckItem label="古いキーを廃止予定にする" checked={planRevoke} onChange={setPlanRevoke}>
                失効が済むまで、Task に表示されます
              </CheckItem>
            )}
          </ul>
          {preview.skippedNoteCount > 0 && (
            <p className="text-sm text-muted-foreground">
              変更する権限のないノートが {preview.skippedNoteCount} 件あります。引き継ぐには、ノートの管理者に依頼してください。
            </p>
          )}
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onBack} disabled={isSubmitting}>
          戻る
        </Button>
        <Button variant="primary" onClick={submit} disabled={!preview} busy={isSubmitting} busyLabel="引き継ぎ中...">
          引き継ぐ
        </Button>
      </div>
    </div>
  )
}

function CheckItem({
  label,
  checked,
  onChange,
  children,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={`${id}-detail`}
        className="mt-1"
      />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {label}
        </label>
        <div id={`${id}-detail`} className="text-muted-foreground [overflow-wrap:anywhere]">
          {children}
        </div>
      </div>
    </li>
  )
}

/** 新しいキーに別の値が入っているときだけ、上書きされる値も示す */
function ChangeText({ before, after }: { before: string | number | null; after: string | null }) {
  if (before === null || before === after) return <>「{after}」に設定</>
  return (
    <>
      「{before}」から「{after}」に変更
    </>
  )
}
