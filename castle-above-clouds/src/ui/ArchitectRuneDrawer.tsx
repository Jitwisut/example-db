import { CircleAlert, CircleCheck, Database, Download, Eraser, ExternalLink, Play, ScrollText, Table2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { StatementResult, TableSchemaInfo } from '../sql/types'
import { PanelHead, Switch } from './kit'

const RUNE_SPELLS: { key: TKey; sql: string }[] = [
  {
    key: 'rune.spell.aurora',
    sql: `UPDATE lanterns\nSET color = CASE id % 3 WHEN 0 THEN 'cyan' WHEN 1 THEN 'purple' ELSE 'pink' END,\n    brightness = 0.95,\n    active = 1;`,
  },
  {
    key: 'rune.spell.gilded',
    sql: `UPDATE buildings\nSET roof_color = 'gold'\nWHERE type IN ('keep', 'tower', 'observatory');`,
  },
  {
    key: 'rune.spell.tower',
    sql: `INSERT INTO buildings (island_id, name, type, roof_color)\nVALUES (1, 'Rune Spire', 'tower', 'purple');`,
  },
  {
    key: 'rune.spell.glow',
    sql: `INSERT INTO decorations (island_id, kind, color)\nVALUES (1, 'glow_tree', 'cyan');`,
  },
  {
    key: 'rune.spell.join',
    sql: `SELECT buildings.name AS building,\n       islands.name   AS island\nFROM buildings\nJOIN islands\n  ON buildings.island_id = islands.id;`,
  },
  {
    key: 'rune.spell.group',
    sql: `SELECT roof_color, COUNT(*) AS total\nFROM buildings\nGROUP BY roof_color;`,
  },
  {
    key: 'rune.spell.order',
    sql: `SELECT name, altitude, district\nFROM islands\nORDER BY altitude DESC;`,
  },
]

const MAX_ROWS = 30

interface ArchitectRuneDrawerProps {
  open: boolean
  tickerEnabled: boolean
  lastResult: StatementResult | null
  statusText: string
  statusError: boolean
  running: boolean
  tables: TableSchemaInfo[]
  externalSql?: { sql: string; seq: number } | null
  onClose: () => void
  onRunSql: (sql: string) => void
  onToggleTicker: () => void
  onRefreshSchema: () => void
  onExportSql: () => void
  onExportDb: () => void
  onClearViz: () => void
}

export function ArchitectRuneDrawer({
  open,
  tickerEnabled,
  lastResult,
  statusText,
  statusError,
  running,
  tables,
  externalSql,
  onClose,
  onRunSql,
  onToggleTicker,
  onRefreshSchema,
  onExportSql,
  onExportDb,
  onClearViz,
}: ArchitectRuneDrawerProps) {
  const { t } = usePrefs()
  const [sql, setSql] = useState(RUNE_SPELLS[0].sql)
  const [showGuide, setShowGuide] = useState(false)

  useEffect(() => {
    if (externalSql?.sql) setSql(externalSql.sql)
  }, [externalSql])

  useEffect(() => {
    if (open && showGuide) onRefreshSchema()
  }, [open, showGuide, onRefreshSchema])

  if (!open) return null

  return (
    <aside
      className="drawer drawer--left drawer--rune panel"
      aria-labelledby="rune-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="drawer__head">
        <PanelHead
          titleId="rune-title"
          icon={
            <span className="drawer-title-icon">
              <ScrollText size={18} aria-hidden="true" />
            </span>
          }
          title={t('rune.title')}
          eyebrow={t('rune.sub')}
          onClose={onClose}
        />
      </div>

      <div className="drawer__body">
        <div className="seg seg--block" role="tablist" aria-label={t('rune.view')}>
          <button type="button" role="tab" aria-selected={!showGuide} className="seg__item" onClick={() => setShowGuide(false)}>
            <ScrollText size={15} aria-hidden="true" /> {t('rune.console')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showGuide}
            className="seg__item"
            onClick={() => {
              setShowGuide(true)
              onRefreshSchema()
            }}
          >
            <Table2 size={15} aria-hidden="true" /> {t('rune.guide')}
          </button>
        </div>

        {showGuide ? (
          <div className="stack">
            <p className="field__hint" style={{ margin: 0, fontSize: 'var(--fs-sm)', lineHeight: 'var(--lh-text)' }}>
              {t('rune.guideIntro')}
            </p>
            {tables.map((tb) => (
              <div key={tb.name} className="box stack-sm">
                <div className="row-between">
                  <strong className="mono text-brass">{tb.name}</strong>
                  <span className="field__hint num">{t('rune.rows', { n: tb.rowCount })}</span>
                </div>
                <div className="row" style={{ gap: '0.3rem' }}>
                  {tb.columns.map((c) => (
                    <span key={c.name} className={`chip mono ${c.pk ? 'chip--brass' : c.fk ? 'chip--sky' : ''}`}>
                      {c.name}
                      {c.pk ? ' · PK' : c.fk ? ` → ${c.fk.table}` : ''}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn--sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    const q = `SELECT * FROM ${tb.name} ORDER BY id;`
                    setSql(q)
                    setShowGuide(false)
                    onRunSql(q)
                  }}
                >
                  <Play size={14} aria-hidden="true" />
                  <span className="mono">SELECT * FROM {tb.name}</span>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="stack-sm">
              <span className="field__label">{t('rune.spells')}</span>
              <div className="row" style={{ gap: '0.35rem' }}>
                {RUNE_SPELLS.map((sp) => (
                  <button key={sp.key} type="button" className="btn btn--sm" aria-pressed={sql === sp.sql} onClick={() => setSql(sp.sql)}>
                    {t(sp.key)}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              className="textarea textarea--code"
              style={{ minHeight: '8rem' }}
              value={sql}
              spellCheck={false}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  if (!running) onRunSql(sql)
                }
              }}
              aria-label={t('rune.editor')}
              aria-keyshortcuts="Meta+Enter Control+Enter"
            />

            <div className="row">
              <button type="button" className="btn btn--primary" disabled={running} aria-busy={running} onClick={() => onRunSql(sql)}>
                <Play size={15} aria-hidden="true" /> {t('rune.run')}
                <span className="kbd" style={{ background: 'transparent', color: 'inherit', borderColor: 'rgba(27,19,6,0.35)' }} aria-hidden="true">
                  ⌘↵
                </span>
              </button>
              <button type="button" className="btn btn--ghost" onClick={onClearViz}>
                <Eraser size={15} aria-hidden="true" /> {t('rune.clearViz')}
              </button>
            </div>

            {statusText ? (
              <div className={`notice ${statusError ? 'notice--error' : 'notice--ok'}`} role={statusError ? 'alert' : 'status'}>
                {statusError ? <CircleAlert size={15} aria-hidden="true" /> : <CircleCheck size={15} aria-hidden="true" />}
                <span className="mono" style={{ fontSize: 'var(--fs-xs)' }}>
                  {statusText}
                </span>
              </div>
            ) : null}

            {lastResult && lastResult.columns.length > 0 ? (
              <div className="stack-sm">
                <div className="result-table">
                  <table>
                    <thead>
                      <tr>
                        {lastResult.columns.map((c, idx) => (
                          <th key={`${idx}-${c}`} scope="col">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {lastResult.rows.slice(0, MAX_ROWS).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((val, cIdx) => (
                            <td key={cIdx}>{val === null ? 'NULL' : String(val)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {lastResult.rows.length > MAX_ROWS ? (
                  <span className="field__hint">{t('rune.firstRows', { shown: MAX_ROWS, total: lastResult.rows.length })}</span>
                ) : null}
              </div>
            ) : null}

            <Switch checked={tickerEnabled} onChange={onToggleTicker} label={t('rune.ticker')} />
          </>
        )}
      </div>

      <div className="drawer__foot">
        <button type="button" className="btn btn--sm btn--ghost" onClick={onExportSql}>
          <Download size={14} aria-hidden="true" /> {t('rune.exportSql')}
        </button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={onExportDb}>
          <Database size={14} aria-hidden="true" /> {t('rune.exportDb')}
        </button>
        <a className="btn btn--sm btn--ghost" href="/legacy/classic.html" target="_blank" rel="noreferrer">
          <ExternalLink size={14} aria-hidden="true" /> {t('rune.classic')}
        </a>
      </div>
    </aside>
  )
}
