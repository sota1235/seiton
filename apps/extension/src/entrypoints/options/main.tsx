import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { getBaseUrl, setBaseUrl } from '../../lib/config'
import { InvalidBaseUrlError } from '../../lib/origin'
import { hasHostPermission, requestHostPermission } from '../../lib/permissions'

type PermissionState = 'unknown' | 'granted' | 'missing'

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
        あわせて seiton 側の EXTENSION_ALLOWED_ORIGINS にこの拡張の ID（
        <code>{chrome.runtime.id}</code>）が登録されている必要があります。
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
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Options />
  </React.StrictMode>,
)
