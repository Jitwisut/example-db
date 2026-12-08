import { CircleAlert, Lightbulb, Play, ScrollText, TriangleAlert, WandSparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { QUICK_SPELL_CHIPS, castMagicWand, isGeminiWandConfigured } from '../domain/magicWand'
import { spellChipText } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { MagicSpellResult, WorldSnapshot } from '../sql/types'
import { PanelHead } from './kit'

interface MagicWandBarProps {
  open: boolean
  snapshot: WorldSnapshot | null
  unlockedItems: readonly string[]
  getAccessToken?: () => Promise<string | null>
  onClose: () => void
  onExecuteSpell: (spell: MagicSpellResult) => Promise<boolean>
  onOpenInRuneSql: (sql: string) => void
}

export function MagicWandBar({
  open,
  snapshot,
  unlockedItems,
  getAccessToken,
  onClose,
  onExecuteSpell,
  onOpenInRuneSql,
}: MagicWandBarProps) {
  const { t, lang } = usePrefs()
  const [prompt, setPrompt] = useState('')
  const [casting, setCasting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [preview, setPreview] = useState<MagicSpellResult | null>(null)
  const reqSeqRef = useRef(0)

  if (!open) return null

  const geminiReady = isGeminiWandConfigured()

  const handleCompile = async (textOverride?: string) => {
    if (!snapshot || casting || applying) return
    const q = (textOverride ?? prompt).trim()
    if (!q) return
    if (textOverride) setPrompt(textOverride)
    const seq = ++reqSeqRef.current
    setCasting(true)
    try {
      const accessToken = getAccessToken ? await getAccessToken().catch(() => null) : null
      const result = await castMagicWand(q, snapshot, unlockedItems, { accessToken })
      if (seq === reqSeqRef.current) setPreview(result)
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setPreview({
          ok: false,
          sql: '',
          explanation: '',
          summary: '',
          tier: 'local',
          statementsCount: 0,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    } finally {
      if (seq === reqSeqRef.current) setCasting(false)
    }
  }

  const handleApply = async () => {
    if (!preview?.ok || !preview.sql || applying || casting) return
    setApplying(true)
    try {
      const ok = await onExecuteSpell(preview)
      if (ok) {
        setPreview(null)
        setPrompt('')
      }
    } finally {
      setApplying(false)
    }
  }

  return (
    <section
      className="wand-bar panel"
      aria-labelledby="wand-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <PanelHead
        titleId="wand-title"
        icon={
          <span className="drawer-title-icon drawer-title-icon--wand">
            <WandSparkles size={18} aria-hidden="true" />
          </span>
        }
        title={t('wand.title')}
        eyebrow={geminiReady ? t('wand.engineAi') : t('wand.engineLocal')}
        onClose={onClose}
      />

      <form
        className="wand-form"
        onSubmit={(e) => {
          e.preventDefault()
          void handleCompile()
        }}
      >
        <input
          className="input grow"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t('wand.placeholder')}
          aria-label={t('wand.input')}
          autoFocus
        />
        <button type="submit" className="btn btn--primary" disabled={casting || !prompt.trim()} aria-busy={casting}>
          <WandSparkles size={16} aria-hidden="true" /> {casting ? t('wand.casting') : t('wand.compile')}
        </button>
      </form>

      <div className="stack-sm">
        <span className="field__hint row" style={{ gap: '0.35rem' }}>
          <Lightbulb size={13} aria-hidden="true" /> {t('wand.ideas')}
        </span>
        <div className="row">
          {QUICK_SPELL_CHIPS.map((chip) => {
            const text = spellChipText(chip, lang)
            return (
              <button
                key={chip.id}
                type="button"
                className="btn btn--sm"
                title={text.prompt}
                disabled={casting || applying}
                onClick={() => void handleCompile(text.prompt)}
              >
                {text.label}
              </button>
            )
          })}
        </div>
      </div>

      {preview ? (
        preview.ok ? (
          <div className="box stack" aria-live="polite">
            <div className="row-between">
              <span style={{ fontSize: 'var(--fs-sm)' }}>{preview.explanation}</span>
              <span className="chip chip--sky">{t('wand.statements', { n: preview.statementsCount })}</span>
            </div>
            {preview.warning ? (
              <div className="notice notice--brass">
                <TriangleAlert size={15} className="text-brass" aria-hidden="true" />
                <span>{preview.warning}</span>
              </div>
            ) : null}
            <pre className="code">{preview.sql}</pre>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  onOpenInRuneSql(preview.sql)
                  onClose()
                }}
              >
                <ScrollText size={15} aria-hidden="true" /> {t('wand.editInRune')}
              </button>
              <button type="button" className="btn btn--primary" disabled={applying} aria-busy={applying} onClick={() => void handleApply()}>
                <Play size={15} aria-hidden="true" /> {applying ? t('wand.casting') : t('wand.apply')}
              </button>
            </div>
          </div>
        ) : (
          <div className="notice notice--error" role="alert">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{preview.error}</span>
          </div>
        )
      ) : null}
    </section>
  )
}
