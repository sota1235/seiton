import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { getBaseUrl, setBaseUrl } from '../../lib/config'
import { InvalidBaseUrlError } from '../../lib/origin'
import { adapters } from '../../adapters/registry'
import { promptOrigins } from '../../lib/sync-prompt'
import { hasHostPermission, requestHostPermission, requestPromptAccess } from '../../lib/permissions'

type PermissionState = 'unknown' | 'granted' | 'missing'

/** 同期の案内のオン・オフ。状態は SaaS への権限の有無そのもので、別には保存しない */
function PromptToggle({ serviceName }: { serviceName: string }) {
  const origins = promptOrigins(adapters.filter((a) => a.servicePresetName === serviceName))
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void chrome.permissions.contains({ origins }).then(setEnabled)
  }, [serviceName])

  const toggle = async (next: boolean) => {
    setError(null)
    try {
      if (next) await requestPromptAccess(origins)
      else await chrome.permissions.remove({ origins })
    } catch (err) {
      setError(`変更できませんでした: ${err instanceof Error ? err.message : String(err)}`)
    }
    setEnabled(await chrome.permissions.contains({ origins }))
  }

  return (
    <div>
      <label>
        <input type="checkbox" checked={enabled} onChange={(e) => void toggle(e.target.checked)} /> {serviceName}
      </label>
      {error && <p style={{ color: '#b91c1c', fontSize: 13 }}>{error}</p>}
    </div>
  )
}

const serviceNames = [...new Set(adapters.map((adapter) => adapter.servicePresetName))]

function Options() {
  const [value, setValue] = useState('')
  const [savedUrl, setSavedUrl] = useState('')
  const [permission, setPermission] = useState<PermissionState>('unknown')
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    void getBaseUrl().then(async (url) => {
      setValue(url)
      setSavedUrl(url)
      setPermission((await hasHostPermission(url)) ? 'granted' : 'missing')
    })
  }, [])

  /**
   * 接続先への host permission を要求し、結果を状態とメッセージに反映する。
   * chrome.permissions.request はユーザー操作のハンドラ内でしか呼べないため、
   * 保存ボタン・許可ボタンのクリックから直接呼ぶ
   */
  const grant = async (url: string, afterSave: boolean) => {
    let granted: boolean
    try {
      granted = await requestHostPermission(url)
    } catch (err) {
      setPermission('missing')
      setMessage({
        kind: 'error',
        text: `${afterSave ? '保存しましたが、' : ''}アクセス許可を要求できませんでした: ${
          err instanceof Error ? err.message : String(err)
        }`,
      })
      return
    }
    setPermission(granted ? 'granted' : 'missing')
    if (granted) {
      setMessage({ kind: 'ok', text: `${afterSave ? '保存し、' : ''}接続先へのアクセスを許可しました` })
    } else {
      setMessage({
        kind: 'error',
        text: `${afterSave ? '保存しましたが、' : ''}接続先へのアクセスが許可されませんでした。「アクセスを許可」を押してください`,
      })
    }
  }

  // 保存とアクセス許可の要求を1つのクリックで行う
  const handleSave = async () => {
    setMessage(null)
    let normalized: string
    try {
      normalized = await setBaseUrl(value)
    } catch (err) {
      if (err instanceof InvalidBaseUrlError) {
        setMessage({ kind: 'error', text: err.message })
        return
      }
      throw err
    }
    setValue(normalized)
    setSavedUrl(normalized)
    await grant(normalized, true)
  }

  const handleGrant = () => grant(savedUrl, false)

  return (
    <div style={{ padding: 24, maxWidth: 560 }}>
      <h1 style={{ fontSize: 18 }}>seiton sync 設定</h1>
      <label>
        seiton の URL（staging / production / ローカルの切り替え）
        <input
          type="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="http://localhost:3000"
          style={{ display: 'block', width: '100%', padding: 8, marginTop: 4 }}
        />
      </label>
      <p style={{ color: '#6b7280', fontSize: 12 }}>
        保存時に、この URL へのアクセス許可を Chrome が確認します（ビルドし直しは不要）。
        この拡張の ID: <code>{chrome.runtime.id}</code>
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button onClick={() => void handleSave()} style={{ padding: '6px 14px' }}>
          保存
        </button>
        {permission === 'missing' && (
          <button onClick={() => void handleGrant()} style={{ padding: '6px 14px' }}>
            アクセスを許可
          </button>
        )}
        <span style={{ fontSize: 12, color: permission === 'granted' ? '#047857' : '#b45309' }}>
          {permission === 'granted' && `アクセス許可済み: ${savedUrl}`}
          {permission === 'missing' && `未許可: ${savedUrl}`}
        </span>
      </div>
      {message && (
        <p style={{ color: message.kind === 'ok' ? '#047857' : '#b91c1c', fontSize: 13 }}>
          {message.text}
        </p>
      )}
      <h2 style={{ fontSize: 15, marginTop: 24 }}>同期の案内</h2>
      <p style={{ color: '#6b7280', fontSize: 12 }}>
        オンにしたサービスでは、同期の対象のページを開いたときに、最後の確認から 30 日たっていれば右上でお知らせします。オンにするとき、そのサービスへのアクセス許可を Chrome が確認します。「閉じる」や「このページでは表示しない」を取り消すには、オフにしてからオンに戻してください。
      </p>
      {serviceNames.map((name) => (
        <PromptToggle key={name} serviceName={name} />
      ))}
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Options />
  </React.StrictMode>,
)
