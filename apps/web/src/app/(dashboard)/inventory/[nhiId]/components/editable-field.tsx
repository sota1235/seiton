'use client'

import { useState } from 'react'
import { Pencil, Check, X } from 'lucide-react'

export type EditableFieldProps = {
  value: string | null
  onSave: (value: string) => Promise<void>
  placeholder?: string
}

export function EditableField({ value, onSave, placeholder }: EditableFieldProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    if (draft === (value ?? '')) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await onSave(draft)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  function handleCancel() {
    setDraft(value ?? '')
    setEditing(false)
  }

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="text-sm border rounded px-2 py-0.5 bg-white text-gray-700 w-40"
          autoFocus
          disabled={saving}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave()
            if (e.key === 'Escape') handleCancel()
          }}
        />
        <button
          onClick={handleSave}
          disabled={saving}
          className="p-0.5 text-green-600 hover:text-green-800"
        >
          <Check className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleCancel}
          disabled={saving}
          className="p-0.5 text-gray-400 hover:text-gray-600"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1 group">
      <span>{value ?? <span className="text-gray-400">{placeholder ?? '—'}</span>}</span>
      <button
        onClick={() => {
          setDraft(value ?? '')
          setEditing(true)
        }}
        className="p-0.5 text-gray-300 opacity-0 group-hover:opacity-100 hover:text-gray-500 transition-opacity"
      >
        <Pencil className="w-3 h-3" />
      </button>
    </span>
  )
}
