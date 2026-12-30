'use client'

import { useId, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { formatIssueLabels, issueLabelsError, parseIssueLabels } from '@seiton/shared'
import { Dialog } from '@/components/dialog'
import { ErrorBanner } from '@/components/error-banner'
import { FormFooter } from '@/components/form-footer'
import { Button, IconButton } from '@/components/ui/button'
import { Input, Select, TextField } from '@/components/ui/field'
import { useTeamOptions } from '@/hooks/use-team-options'
import { apiErrorMessage } from '@/lib/api-error'
import { ISSUE_RULE_DEFAULT_LABEL } from '@/lib/issue-rules'

export type IssueRuleView = { team: { id: string; name: string } | null; labels: string[] }

type TeamRow = { key: number; teamId: string; labels: string }

const toTeamRows = (rules: IssueRuleView[]): TeamRow[] =>
  rules.flatMap(({ team, labels }, key) => (team ? [{ key, teamId: team.id, labels: formatIssueLabels(labels) }] : []))

const toDefaultLabels = (rules: IssueRuleView[]) =>
  formatIssueLabels(rules.find(({ team }) => team === null)?.labels ?? [])

/** 作成する Issue に付けるラベルを、オーナーチームごとに決めるダイアログ */
export function IssueLabelsDialog({
  open,
  onClose,
  integrationId,
  currentRules,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  integrationId: string
  currentRules: IssueRuleView[]
  onSaved: () => void
}) {
  const [rows, setRows] = useState(() => toTeamRows(currentRules))
  const [defaultLabels, setDefaultLabels] = useState(() => toDefaultLabels(currentRules))
  const [nextKey, setNextKey] = useState(currentRules.length)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { teams, error: teamsError } = useTeamOptions(open)
  const headingId = useId()

  // 開くたびに現在の値へ戻す（編集途中で閉じた内容を持ち越さない）
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setRows(toTeamRows(currentRules))
      setDefaultLabels(toDefaultLabels(currentRules))
      setNextKey(currentRules.length)
      setError(null)
    }
  }

  // チームの一覧を読み込む前や、読み込めなかったときも、設定済みのチームの名前を出す
  const names = new Map(currentRules.flatMap(({ team }) => (team ? [[team.id, team.name] as const] : [])))
  for (const team of teams) names.set(team.id, team.name)
  const usedTeamIds = new Set(rows.map((row) => row.teamId))
  const optionsFor = (teamId: string) => [...names].filter(([id]) => id === teamId || !usedTeamIds.has(id))

  function updateRow(key: number, values: Partial<TeamRow>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...values } : row)))
  }

  function addRow() {
    setRows((current) => [...current, { key: nextKey, teamId: '', labels: '' }])
    setNextKey(nextKey + 1)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const teamRules = rows.map((row) => ({ teamId: row.teamId, labels: parseIssueLabels(row.labels) }))
    const fallback = parseIssueLabels(defaultLabels)
    const rules = [...teamRules, ...(fallback.length > 0 ? [{ teamId: null, labels: fallback }] : [])]
    const emptyRule = teamRules.find(({ labels }) => labels.length === 0)
    const invalid = emptyRule
      ? `${names.get(emptyRule.teamId)} のラベルを入力してください`
      : rules.map(({ labels }) => issueLabelsError(labels)).find((message) => message !== null)
    if (invalid) {
      setError(invalid)
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/integrations/${integrationId}/issue-rules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules }),
      })
      if (!res.ok) {
        setError(await apiErrorMessage(res, '保存に失敗しました'))
        return
      }
      onSaved()
      onClose()
    } catch {
      setError('保存に失敗しました')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Issue のラベルを変更" className="max-w-xl p-0">
      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        <p className="text-sm text-muted-foreground">
          複数のラベルは「,」で区切ります。これから作成する Issue に付き、作成済みの Issue は変わりません。
        </p>
        <div role="group" aria-labelledby={headingId} className="space-y-3">
          <p id={headingId} className="text-sm font-medium">オーナーチームごとのラベル</p>
          {rows.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]"
              data-testid="issue-label-row"
            >
              <Select
                aria-label="オーナーチーム"
                required
                value={row.teamId}
                onChange={(e) => updateRow(row.key, { teamId: e.target.value })}
              >
                <option value="">チームを選択</option>
                {optionsFor(row.teamId).map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </Select>
              <Input
                aria-label="ラベル"
                required
                value={row.labels}
                onChange={(e) => updateRow(row.key, { labels: e.target.value })}
                placeholder="security, team:platform"
                className="order-last col-span-2 font-mono sm:order-none sm:col-span-1"
              />
              <IconButton
                label={`${names.get(row.teamId) ?? '未選択のチーム'} の設定を削除`}
                icon={<Trash2 />}
                onClick={() => setRows((current) => current.filter(({ key }) => key !== row.key))}
              />
            </div>
          ))}
          {teamsError && <ErrorBanner message={teamsError} />}
          <Button size="sm" icon={<Plus />} onClick={addRow} disabled={rows.length >= names.size}>
            チームを追加
          </Button>
        </div>
        <TextField
          label={ISSUE_RULE_DEFAULT_LABEL}
          value={defaultLabels}
          onChange={(e) => setDefaultLabels(e.target.value)}
          placeholder="security"
          className="font-mono"
          hint="オーナーチームが未設定か、上にないチームのときに付けます。空ならラベルを付けません。"
        />
        {error && <ErrorBanner message={error} />}
        <FormFooter onCancel={onClose} submitLabel="保存する" busyLabel="保存中..." isSubmitting={isSaving} />
      </form>
    </Dialog>
  )
}
