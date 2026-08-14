import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { getBaseUrl, setBaseUrl } from '../../lib/config'

function Options() {
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void getBaseUrl().then(setValue)
  }, [])

  const handleSave = async () => {
    await setBaseUrl(value)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div style={{ padding: 24, maxWidth: 560 }}>
      <h1 style={{ fontSize: 18 }}>seiton sync 設定</h1>
      <label>
        seiton の URL（staging / production の切り替え）
        <input
          type="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="http://localhost:3000"
          style={{ display: 'block', width: '100%', padding: 8, marginTop: 4 }}
        />
      </label>
      <p style={{ color: '#6b7280', fontSize: 12 }}>
        注意: 接続先はビルド時の host_permissions（WXT_SEITON_ORIGINS）に含まれ、かつ seiton 側の
        EXTENSION_ALLOWED_ORIGINS にこの拡張の ID が登録されている必要があります。
      </p>
      <button onClick={() => void handleSave()} style={{ padding: '6px 14px' }}>
        保存
      </button>
      {saved && <span style={{ marginLeft: 8, color: '#047857' }}>保存しました</span>}
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Options />
  </React.StrictMode>,
)
