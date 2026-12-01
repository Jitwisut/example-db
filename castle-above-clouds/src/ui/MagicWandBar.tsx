import { Code2, Play, Sparkles, Wand2, X } from 'lucide-react'
import { useState } from 'react'
import { QUICK_SPELL_CHIPS, castMagicWand, isGeminiWandConfigured } from '../domain/magicWand'
import type { MagicSpellResult, WorldSnapshot } from '../sql/types'

interface MagicWandBarProps {
  open: boolean
  snapshot: WorldSnapshot | null
  unlockedItems: readonly string[]
  onClose: () => void
  onExecuteSpell: (spell: MagicSpellResult) => Promise<void>
  onOpenInRuneSql: (sql: string) => void
}

export function MagicWandBar({
  open,
  snapshot,
  unlockedItems,
  onClose,
  onExecuteSpell,
  onOpenInRuneSql,
}: MagicWandBarProps) {
  const [prompt, setPrompt] = useState('')
  const [casting, setCasting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [preview, setPreview] = useState<MagicSpellResult | null>(null)

  if (!open) return null

  const geminiReady = isGeminiWandConfigured()

  const handleCompile = async (textOverride?: string) => {
    if (!snapshot) return
    const q = (textOverride ?? prompt).trim()
    if (!q) return
    if (textOverride) setPrompt(textOverride)
    setCasting(true)
    try {
      const result = await castMagicWand(q, snapshot, unlockedItems)
      setPreview(result)
    } finally {
      setCasting(false)
    }
  }

  const handleApply = async () => {
    if (!preview?.ok || !preview.sql) return
    setApplying(true)
    try {
      await onExecuteSpell(preview)
      setPreview(null)
      setPrompt('')
    } finally {
      setApplying(false)
    }
  }

  return (
    <section className="wand-bar glass-strong" aria-label="AI-to-SQL Magic Wand">
      <div className="wand-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Wand2 size={15} color="#c08cff" />
          <strong style={{ fontSize: 13 }}>AI-to-SQL Magic Wand</strong>
          <span
            className="mode-badge"
            style={{
              color: geminiReady ? '#c08cff' : 'var(--cyan)',
              borderColor: geminiReady ? 'rgba(192, 140, 255, 0.45)' : 'rgba(123, 232, 255, 0.4)',
            }}
          >
            {geminiReady ? '✦ Gemini Proxy + Local' : '⚡ Local Thai/EN Engine'}
          </span>
        </div>
        <button className="mini-btn" onClick={onClose} title="ปิด Magic Wand">
          <X size={14} />
        </button>
      </div>

      <form
        className="wand-form"
        onSubmit={(e) => {
          e.preventDefault()
          void handleCompile()
        }}
      >
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='พิมพ์คำสั่งไทย/EN เช่น "สร้างหอคอยสีม่วงล้อมรอบปราสาท 4 ต้น และเปิดโหมดออโรร่า"'
          autoFocus
        />
        <button className="pill-btn primary" type="submit" disabled={casting || !prompt.trim()}>
          <Sparkles size={14} /> {casting ? 'กำลังร่าย...' : 'แปลงเป็น SQL'}
        </button>
      </form>

      <div className="wand-chips">
        {QUICK_SPELL_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="mini-btn"
            onClick={() => void handleCompile(chip.prompt)}
            title={chip.prompt}
          >
            ✦ {chip.label}
          </button>
        ))}
      </div>

      {preview && (
        <div className={`wand-preview ${preview.ok ? '' : 'err'}`}>
          {preview.ok ? (
            <>
              <div className="wand-preview-meta">
                <span>
                  {preview.tier === 'gemini' ? '✦ Gemini AI' : '⚡ Local Spell Engine'} ·{' '}
                  {preview.statementsCount} คำสั่ง SQL
                </span>
                <span style={{ color: 'var(--ink)' }}>{preview.explanation}</span>
              </div>
              {preview.warning && <div className="wand-warn">⚠ {preview.warning}</div>}
              <pre className="wand-sql">{preview.sql}</pre>
              <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    onOpenInRuneSql(preview.sql)
                    onClose()
                  }}
                >
                  <Code2 size={13} /> แก้ต่อใน Rune SQL
                </button>
                <button
                  type="button"
                  className="pill-btn primary"
                  disabled={applying}
                  onClick={() => void handleApply()}
                >
                  <Play size={13} /> {applying ? 'กำลังร่าย...' : 'ร่ายคาถาลงเกาะ (Apply)'}
                </button>
              </div>
            </>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--err)' }}>⚠ {preview.error}</div>
          )}
        </div>
      )}
    </section>
  )
}
