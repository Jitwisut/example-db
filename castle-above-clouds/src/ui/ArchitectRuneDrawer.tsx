import {
  BookOpen,
  Code2,
  Database,
  Download,
  ExternalLink,
  Play,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { StatementResult, TableSchemaInfo } from '../sql/types'

interface RuneSpell {
  label: string
  sql: string
}

const RUNE_SPELLS: RuneSpell[] = [
  {
    label: '✨ Aurora Lanterns',
    sql: `UPDATE lanterns\nSET color = CASE id % 3 WHEN 0 THEN 'cyan' WHEN 1 THEN 'purple' ELSE 'pink' END,\n    brightness = 0.95,\n    active = 1;`,
  },
  {
    label: '👑 Gilded Roofs',
    sql: `UPDATE buildings\nSET roof_color = 'gold'\nWHERE type IN ('keep', 'tower', 'observatory');`,
  },
  {
    label: '🏰 Spawn Rune Tower',
    sql: `INSERT INTO buildings (island_id, name, type, roof_color)\nVALUES (1, 'Rune Spire', 'tower', 'purple');`,
  },
  {
    label: '🌸 Plant Glow Tree',
    sql: `INSERT INTO decorations (island_id, kind, color)\nVALUES (1, 'glow_tree', 'cyan');`,
  },
  {
    label: '🌉 JOIN Isle',
    sql: `SELECT buildings.name AS building,\n       islands.name   AS island\nFROM buildings\nJOIN islands\n  ON buildings.island_id = islands.id;`,
  },
  {
    label: '📊 GROUP BY Roof',
    sql: `SELECT roof_color, COUNT(*) AS total\nFROM buildings\nGROUP BY roof_color;`,
  },
  {
    label: '🔎 ORDER BY Altitude',
    sql: `SELECT name, altitude, district\nFROM islands\nORDER BY altitude DESC;`,
  },
]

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
    <aside className="rune-drawer glass-strong" aria-label="Architect Rune SQL Console">
      <div className="rune-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={15} color="#7be8ff" />
          <div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.2em', color: 'var(--cyan)' }}>
              ARCHITECT RUNE · SQLITE WASM
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-soft)' }}>คัมภีร์ SQL ลับ — คุมทั้งเกาะด้วยคำสั่งจริง</div>
          </div>
        </div>
        <button className="mini-btn" onClick={onClose} aria-label="Close Rune Drawer">
          <X size={14} />
        </button>
      </div>

      <div className="rune-body">
        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
          <div className="btn-row">
            <button
              className={`mini-btn ${!showGuide ? 'active' : ''}`}
              style={!showGuide ? { borderColor: 'var(--cyan)', color: 'var(--cyan)' } : undefined}
              onClick={() => setShowGuide(false)}
            >
              <Terminal size={13} /> Rune Console
            </button>
            <button
              className={`mini-btn ${showGuide ? 'active' : ''}`}
              style={showGuide ? { borderColor: 'var(--cyan)', color: 'var(--cyan)' } : undefined}
              onClick={() => {
                setShowGuide(true)
                onRefreshSchema()
              }}
            >
              <BookOpen size={13} /> Table Guide
            </button>
          </div>

          <button className="mini-btn" onClick={onToggleTicker} title="แสดงคำสั่ง SQL สดทุกครั้งที่คลิกสร้าง">
            <Code2 size={13} /> Ticker: {tickerEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {showGuide ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
              ทุกการคลิกวางอาคาร ของตกแต่ง และตะเกียง ถูกเก็บอยู่ใน SQLite 6 ตารางนี้จริง ๆ กดปุ่มเพื่อลอง Query ได้เลย:
            </div>
            {tables.map((t) => (
              <div
                key={t.name}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 9,
                  padding: 10,
                  background: 'rgba(255,255,255,0.025)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong style={{ fontFamily: 'var(--mono)', fontSize: 12.5, color: 'var(--warm)' }}>{t.name}</strong>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--muted)' }}>
                    {t.rowCount} ROWS
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                  {t.columns.map((c) => (
                    <span
                      key={c.name}
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 10,
                        padding: '2px 6px',
                        borderRadius: 4,
                        border: '1px solid var(--line)',
                        color: c.pk ? 'var(--warm)' : c.fk ? 'var(--cyan)' : 'var(--ink-soft)',
                      }}
                    >
                      {c.name}
                      {c.pk ? ' PK' : c.fk ? ` → ${c.fk.table}` : ''}
                    </span>
                  ))}
                </div>
                <button
                  className="mini-btn"
                  onClick={() => {
                    const q = `SELECT * FROM ${t.name} ORDER BY id;`
                    setSql(q)
                    setShowGuide(false)
                    onRunSql(q)
                  }}
                >
                  SELECT * FROM {t.name} →
                </button>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div>
              <div className="field-label">เวทมนตร์คำสั่งลัด (Rune Spells)</div>
              <div className="spell-chips">
                {RUNE_SPELLS.map((sp) => (
                  <button
                    key={sp.label}
                    className="spell-chip"
                    onClick={() => {
                      setSql(sp.sql)
                    }}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              className="sql-textarea"
              value={sql}
              spellCheck={false}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  onRunSql(sql)
                }
              }}
              aria-label="SQL Rune Input"
            />

            <div className="btn-row">
              <button
                className="pill-btn primary"
                disabled={running}
                onClick={() => onRunSql(sql)}
                style={{ padding: '7px 14px' }}
              >
                <Play size={13} /> RUN RUNE (⌘↵)
              </button>
              <button className="mini-btn" onClick={onClearViz}>
                ล้างไฮไลต์ 3D
              </button>
            </div>

            {statusText && (
              <div
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: 11,
                  color: statusError ? 'var(--danger)' : 'var(--warm)',
                  lineHeight: 1.5,
                }}
              >
                {statusText}
              </div>
            )}

            {lastResult && lastResult.columns.length > 0 && (
              <div className="sql-result-box">
                <table>
                  <thead>
                    <tr>
                      {lastResult.columns.map((c) => (
                        <th key={c}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {lastResult.rows.slice(0, 30).map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((val, cIdx) => (
                          <td key={cIdx}>{val === null ? 'NULL' : String(val)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        <div
          style={{
            marginTop: 'auto',
            paddingTop: 10,
            borderTop: '1px solid var(--line)',
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          <button className="mini-btn" onClick={onExportSql}>
            <Download size={12} /> Export .sql Scroll
          </button>
          <button className="mini-btn" onClick={onExportDb}>
            <Database size={12} /> Download .db
          </button>
          <a
            className="mini-btn"
            href="/legacy/classic.html"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none' }}
          >
            <ExternalLink size={12} /> Classic Lab
          </a>
        </div>
      </div>
    </aside>
  )
}
