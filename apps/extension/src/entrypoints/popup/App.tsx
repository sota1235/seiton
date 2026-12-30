import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react'
import { adapters, findAdapter, findAdapterById } from '../../adapters/registry'
import { EXTENSION_DOWNLOAD_PAGE_PATH, type SyncApplyResult, type SyncPreviewResult } from '@seiton/shared'
import type { SessionInfo } from '../../lib/api-client'
import { getBaseUrl } from '../../lib/config'
import { hasHostPermission, requestHostPermission, requestPromptAccess } from '../../lib/permissions'
import type {
  ApplyResponse,
  BackgroundRequest,
  BackgroundResponse,
  ScanResponse,
  ScanSuccess,
  SessionResponse,
  DiagnoseResponse,
} from '../../lib/messages'
import { buildSyncPayload } from '../../lib/payload'
import { formatDiagnostics } from '../../lib/diagnostics'
import { hasUnsynced, isUpToDate } from '../../lib/preview-state'
import { promptOrigins } from '../../lib/sync-prompt'
import { isOlderVersion } from '../../lib/version'
import type { SyncPayload } from '../../schemas/sync-payload'

function send<T>(request: BackgroundRequest): Promise<BackgroundResponse<T>> {
  return chrome.runtime.sendMessage(request)
}

const DISPOSITION_LABELS: Record<string, string> = {
  create: '新規',
  update: '更新',
  unchanged: '変更なし',
  possible_duplicate: '重複疑い',
}

const FIELD_LABELS: Record<string, string> = {
  identifierHint: '識別子ヒント',
  configUrl: '設定画面の URL',
  permissions: '権限',
  lastUsedAt: '最終使用日時',
  displayName: '表示名',
  reappeared: '再び検出',
}

const styles = {
  container: { padding: 12 },
  section: { marginBottom: 12 },
  error: { color: '#b91c1c', background: '#fef2f2', padding: 8, borderRadius: 4 },
  warning: { color: '#92400e', background: '#fffbeb', padding: 8, borderRadius: 4 },
  muted: { color: '#6b7280' },
  button: {
    padding: '6px 14px',
    borderRadius: 4,
    border: '1px solid #d1d5db',
    background: '#111827',
    color: '#fff',
    cursor: 'pointer',
  },
  buttonDisabled: { opacity: 0.4, cursor: 'not-allowed' },
  table: { width: '100%', borderCollapse: 'collapse' as const },
  cell: { padding: '4px 6px', borderBottom: '1px solid #e5e7eb', textAlign: 'left' as const },
} as const

export function App() {
  const [baseUrl, setBaseUrlState] = useState('')
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [sessionStatus, setSessionStatus] = useState<
    'loading' | 'ok' | 'unauthenticated' | 'no_permission' | 'redirected' | 'error'
  >('loading')
  const [tabInfo, setTabInfo] = useState<{ id: number; url: string } | null>(null)
  const [scan, setScan] = useState<ScanSuccess | null>(null)
  const [payload, setPayload] = useState<SyncPayload | null>(null)
  const [preview, setPreview] = useState<SyncPreviewResult | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [applyResult, setApplyResult] = useState<SyncApplyResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const extensionOrigin = new URL(chrome.runtime.getURL('/')).origin

  const loadSession = useCallback(async () => {
    const res: SessionResponse = await send<SessionInfo>({ type: 'seiton:session' })
    if (res.ok) {
      setSession(res.data)
      setSessionStatus('ok')
    } else if (res.error.status === 401) {
      setSessionStatus('unauthenticated')
    } else if (res.error.code === 'REDIRECTED') {
      setSessionStatus('redirected')
    } else if (res.error.code === 'ORIGIN_NOT_ALLOWED') {
      setSessionStatus('error')
      setError(
        `seiton がこの拡張からのアクセスを許可していません。拡張とサーバーが最新か確認し、独自にビルドした拡張ならサーバーの EXTENSION_ALLOWED_ORIGINS に ` +
          `${extensionOrigin} を（末尾スラッシュなし・完全一致で）含めてください`,
      )
    } else {
      setSessionStatus('error')
      setError(res.error.code ? `${res.error.message} (${res.error.code})` : res.error.message)
    }
  }, [extensionOrigin])

  useEffect(() => {
    void getBaseUrl().then(async (url) => {
      setBaseUrlState(url)
      // 接続先への host permission が未付与だと fetch 自体が失敗するため、
      // セッション取得の前に確認して許可ボタンを出す
      if (await hasHostPermission(url)) {
        await loadSession()
      } else {
        setSessionStatus('no_permission')
      }
    })
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.id !== undefined && tab.url) setTabInfo({ id: tab.id, url: tab.url })
    })
  }, [loadSession])

  // popup 内のクリックもユーザー操作なので、ここから直接権限を要求できる
  const handleGrantPermission = useCallback(async () => {
    setError(null)
    let granted: boolean
    try {
      granted = await requestHostPermission(baseUrl)
    } catch (err) {
      setError(`アクセス許可を要求できませんでした: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    if (!granted) {
      setError('アクセスが許可されませんでした。もう一度「アクセスを許可」を押すか、設定から接続先を見直してください')
      return
    }
    setSessionStatus('loading')
    await loadSession()
  }, [baseUrl, loadSession])

  const [diagnostics, setDiagnostics] = useState<string | null>(null)
  const handleDiagnose = useCallback(async () => {
    setDiagnostics('診断中…')
    // 任意の権限はユーザー操作の中でしか要求できない。断られても Cookie 以外は診断できる
    await chrome.permissions.request({ permissions: ['cookies'] }).catch(() => false)
    const res: DiagnoseResponse = await send({ type: 'seiton:diagnose' })
    setDiagnostics(res.ok ? formatDiagnostics(res.data) : `診断に失敗しました: ${res.error.message}`)
  }, [])

  // 接続トラブル時の切り分け用。レポートは Cookie の値を含まない（lib/diagnostics.ts）
  const diagnosticsPanel = (
    <div style={{ marginTop: 12 }}>
      <button style={{ ...styles.button, background: '#4b5563' }} onClick={() => void handleDiagnose()}>
        接続を診断
      </button>
      {diagnostics && (
        <textarea
          readOnly
          value={diagnostics}
          style={{ display: 'block', width: '100%', height: 160, marginTop: 8, fontSize: 11, fontFamily: 'monospace' }}
        />
      )}
    </div>
  )

  const openOptions = useCallback((e: MouseEvent) => {
    e.preventDefault()
    void chrome.runtime.openOptionsPage()
  }, [])

  const adapter = useMemo(() => (tabInfo ? findAdapter(tabInfo.url) : null), [tabInfo])

  // 案内がオンかどうかは、SaaS への権限があるかで決まる
  const serviceOrigins = useMemo(
    () => promptOrigins(adapters.filter((a) => a.servicePresetName === adapter?.servicePresetName)),
    [adapter],
  )
  const [promptEnabled, setPromptEnabled] = useState<boolean | null>(null)
  useEffect(() => {
    if (serviceOrigins.length === 0) return
    void chrome.permissions.contains({ origins: serviceOrigins }).then(setPromptEnabled)
  }, [serviceOrigins])
  const handleEnablePrompt = useCallback(async () => {
    try {
      setPromptEnabled(await requestPromptAccess(serviceOrigins))
    } catch (err) {
      setError(`アクセス許可を要求できませんでした: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [serviceOrigins])

  const handleScan = useCallback(async () => {
    if (!tabInfo || !session) return
    setBusy(true)
    setError(null)
    setApplyResult(null)
    try {
      const scanRes: ScanResponse = await send({ type: 'seiton:scan', tabId: tabInfo.id })
      if (!scanRes.ok) {
        setError(scanRes.error.message)
        return
      }
      setScan(scanRes.data)
      if (!scanRes.data.extraction.ok) return

      const built = buildSyncPayload(scanRes.data, session.user.id)
      setPayload(built)
      const previewRes = await send<SyncPreviewResult>({
        type: 'seiton:preview',
        adapterId: scanRes.data.adapter.id,
        payload: built,
      })
      if (!previewRes.ok) {
        setError(previewRes.error.message)
        return
      }
      if (findAdapterById(scanRes.data.adapter.id)?.detailPages && hasUnsynced(previewRes.data)) {
        setError('このキーはまだ同期されていません。先に一覧のページをスキャンして同期してください。')
        return
      }
      setPreview(previewRes.data)
      // 新規・更新はデフォルトで承認済みに、重複疑い・変更なしは未選択にする
      setSelected(
        new Set(
          previewRes.data.items
            .filter((item) => item.disposition === 'create' || item.disposition === 'update')
            .map((item) => item.externalId),
        ),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [tabInfo, session])

  const handleApply = useCallback(async () => {
    if (!payload || !scan) return
    setBusy(true)
    setError(null)
    try {
      const res: ApplyResponse = await send({
        type: 'seiton:apply',
        adapterId: scan.adapter.id,
        payload: { ...payload, approvedExternalIds: [...selected] },
      })
      if (!res.ok) {
        setError(res.error.message)
        return
      }
      setApplyResult(res.data.result)
      setPreview(null)
      setScan(null)
      setPayload(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [payload, scan, selected])

  const toggle = useCallback((externalId: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(externalId)) next.delete(externalId)
      else next.add(externalId)
      return next
    })
  }, [])

  if (sessionStatus === 'loading') {
    return <div style={styles.container}>読み込み中…</div>
  }

  if (sessionStatus === 'no_permission') {
    return (
      <div style={styles.container}>
        <p>接続先 {baseUrl} へのアクセスがまだ許可されていません。</p>
        {error && <div style={{ ...styles.section, ...styles.error }}>{error}</div>}
        <button style={styles.button} onClick={() => void handleGrantPermission()}>
          アクセスを許可
        </button>
        <p style={styles.muted}>
          接続先を変更する場合は<a href="#" onClick={openOptions}>設定</a>から
        </p>
      </div>
    )
  }

  if (sessionStatus === 'redirected') {
    return (
      <div style={styles.container}>
        <p>
          {baseUrl} が認証ページへリダイレクトしました。seiton の手前にある認証（Cloud IAP 等）の
          セッションが切れているか、まだ通過していない可能性があります。
        </p>
        <button style={styles.button} onClick={() => void chrome.tabs.create({ url: baseUrl })}>
          seiton を開いて認証を通す
        </button>
        <p style={styles.muted}>認証後にこの popup を開き直してください。</p>
        {diagnosticsPanel}
      </div>
    )
  }

  if (sessionStatus === 'unauthenticated') {
    return (
      <div style={styles.container}>
        <p>seiton にログインしていません。</p>
        <button style={styles.button} onClick={() => void chrome.tabs.create({ url: `${baseUrl}/login` })}>
          seiton にログイン
        </button>
        <p style={styles.muted}>
          接続先: {baseUrl}（<a href="#" onClick={openOptions}>変更</a>）
        </p>
        {diagnosticsPanel}
      </div>
    )
  }

  if (sessionStatus === 'error') {
    return (
      <div style={styles.container}>
        <div style={{ ...styles.section, ...styles.error }}>{error}</div>
        <p style={styles.muted}>
          接続先: {baseUrl}（<a href="#" onClick={openOptions}>変更</a>）
        </p>
        {diagnosticsPanel}
      </div>
    )
  }

  const currentVersion = chrome.runtime.getManifest().version
  const latestVersion = session?.latestExtensionVersion ?? null
  const updateAvailable = latestVersion !== null && isOlderVersion(currentVersion, latestVersion)

  const applyDisabled = busy || (selected.size === 0 && preview?.disappeared.length === 0)

  const candidateByExternalId = new Map(
    scan?.extraction.ok ? scan.extraction.credentials.map((c) => [c.externalId, c]) : [],
  )

  return (
    <div style={styles.container}>
      <div style={styles.section}>
        <strong>seiton sync</strong>{' '}
        <span style={styles.muted}>
          {session ? `${session.organization.name} / ${session.user.email}` : ''}
        </span>
      </div>

      {updateAvailable && (
        <div role="status" style={{ ...styles.section, ...styles.warning }}>
          新しいバージョン {latestVersion} があります（使用中: {currentVersion}）。古いままだと、正しく同期できないことがあります。
          <div style={{ marginTop: 8 }}>
            <button
              style={styles.button}
              onClick={() => void chrome.tabs.create({ url: `${baseUrl}${EXTENSION_DOWNLOAD_PAGE_PATH}` })}
            >
              ダウンロード画面を開く
            </button>
          </div>
        </div>
      )}

      {error && <div style={{ ...styles.section, ...styles.error }}>{error}</div>}

      {applyResult && (
        <div style={styles.section}>
          <p>
            同期が完了しました: 新規 {applyResult.created} 件 / 更新 {applyResult.updated} 件 /
            変更なし {applyResult.unchanged} 件
            {applyResult.disappeared > 0 && ` / 消失検知 ${applyResult.disappeared} 件`}
          </p>
        </div>
      )}

      {!adapter && (
        <p style={styles.muted}>
          このページに対応するアダプタがありません。対応 SaaS の管理画面（例: Notion の My
          integrations）を開いてください。
        </p>
      )}

      {adapter && !preview && (
        <div style={styles.section}>
          <p>
            {adapter.servicePresetName} のページを検出しました。
          </p>
          <button style={styles.button} onClick={() => void handleScan()} disabled={busy}>
            {busy ? 'スキャン中…' : 'このページをスキャン'}
          </button>
        </div>
      )}

      {adapter && !preview && promptEnabled === false && (
        <div style={styles.section}>
          <button
            style={{ ...styles.button, background: '#fff', color: '#111827' }}
            onClick={() => void handleEnablePrompt()}
          >
            同期の案内を表示する
          </button>
          <p style={styles.muted}>
            {adapter.servicePresetName} の対象のページを開いたとき、最後の確認から 30 日たっていれば右上でお知らせします。{adapter.servicePresetName} へのアクセス許可を Chrome が確認します。
          </p>
        </div>
      )}

      {scan && !scan.extraction.ok && (
        <div style={{ ...styles.section, ...styles.warning }}>
          {scan.extraction.error === 'NOT_LOGGED_IN' && 'SaaS 側にログインしていないようです。'}
          {scan.extraction.error === 'PARSE_FAILED' &&
            'ページを解析できませんでした。レイアウトが変わった可能性があります。拡張の更新を確認してください。'}
          {scan.extraction.error === 'UNSUPPORTED_VIEW' && 'このビューには対応していません。'}
          {scan.extraction.hint && <div>{scan.extraction.hint}</div>}
        </div>
      )}

      {scan?.extraction.ok && scan.extraction.warnings.length > 0 && (
        <div style={{ ...styles.section, ...styles.warning }}>
          一部のカードを解析できませんでした（{scan.extraction.warnings.length} 件）。
          なくなったキーの確認は行いません。
        </div>
      )}

      {preview && (
        <div style={styles.section}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.cell}></th>
                <th style={styles.cell}>名前</th>
                <th style={styles.cell}>差分</th>
              </tr>
            </thead>
            <tbody>
              {preview.items.map((item) => (
                <tr key={item.externalId}>
                  <td style={styles.cell}>
                    <input
                      type="checkbox"
                      checked={selected.has(item.externalId)}
                      disabled={item.disposition === 'unchanged'}
                      onChange={() => toggle(item.externalId)}
                    />
                  </td>
                  <td style={styles.cell}>
                    {candidateByExternalId.get(item.externalId)?.displayName ?? item.externalId}
                    {candidateByExternalId.get(item.externalId)?.metadata['status'] && (
                      <span style={styles.muted}>
                        {' '}
                        （{candidateByExternalId.get(item.externalId)!.metadata['status']}）
                      </span>
                    )}
                  </td>
                  <td style={styles.cell}>
                    {DISPOSITION_LABELS[item.disposition] ?? item.disposition}
                    {item.disposition === 'update' && item.changedFields.length > 0 && (
                      <span style={styles.muted}> ({item.changedFields.map((f) => FIELD_LABELS[f] ?? f).join('、')})</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {preview.disappeared.length > 0 && (
            <div style={{ ...styles.warning, marginTop: 8 }}>
              前回同期に存在した {preview.disappeared.length} 件がページ上に見つかりません（自動では
              revoke しません）:
              <ul>
                {preview.disappeared.map((d) => (
                  <li key={d.externalId}>{d.displayName ?? d.externalId}</li>
                ))}
              </ul>
            </div>
          )}

          {isUpToDate(preview) ? (
            <div style={{ marginTop: 8 }}>
              <p role="status">
                {payload?.partial ? '読み取れたキーに変更はありません。' : '同期状態は最新です。'}
              </p>
              <button style={styles.button} onClick={() => window.close()}>
                閉じる
              </button>
            </div>
          ) : (
            <div style={{ marginTop: 8 }}>
              <button
                style={applyDisabled ? { ...styles.button, ...styles.buttonDisabled } : styles.button}
                onClick={() => void handleApply()}
                disabled={applyDisabled}
              >
                {busy
                  ? '同期中…'
                  : selected.size === 0 && preview.disappeared.length > 0
                    ? `なくなった ${preview.disappeared.length} 件を seiton に記録`
                    : `${selected.size} 件を seiton に同期`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
