import { Code2, Cpu, Play, Plus, Power, Trash2, Wand2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  TRIGGER_EVENTS,
  VISUAL_ACTION_PRESETS,
  type VisualActionId,
  compileVisualTrigger,
} from '../domain/triggers'
import { COLOR_PALETTE } from '../engine/colors'
import { WEATHER_LIST } from '../engine/weather'
import type { TriggerEventType, WeatherPreset, WorldTriggerRow } from '../sql/types'
import { validateSafeWorldSql } from '../sql/validator'

interface LivingTriggersDrawerProps {
  open: boolean
  triggers: WorldTriggerRow[]
  onClose: () => void
  onCreateTrigger: (input: {
    name: string
    event_type: TriggerEventType
    condition_json: string
    sql_action: string
    cooldown_sec: number
  }) => Promise<void>
  onToggleTrigger: (id: number, enabled: number) => Promise<void>
  onDeleteTrigger: (id: number) => Promise<void>
  onTestFireTrigger: (trigger: WorldTriggerRow) => Promise<void>
}

export function LivingTriggersDrawer({
  open,
  triggers,
  onClose,
  onCreateTrigger,
  onToggleTrigger,
  onDeleteTrigger,
  onTestFireTrigger,
}: LivingTriggersDrawerProps) {
  const [mode, setMode] = useState<'visual' | 'sql'>('visual')
  const [name, setName] = useState('พายุปลุกปราสาท')
  const [eventType, setEventType] = useState<TriggerEventType>('on_weather_change')
  const [weatherCond, setWeatherCond] = useState<WeatherPreset | 'any'>('storm')
  const [actionId, setActionId] = useState<VisualActionId>('lantern_color_bright')
  const [color, setColor] = useState('gold')
  const [targetWeather, setTargetWeather] = useState<WeatherPreset>('aurora')
  const [cooldownSec, setCooldownSec] = useState(5)
  const [customSql, setCustomSql] = useState(
    "UPDATE lanterns SET active = 1, brightness = 1.0, color = 'cyan';",
  )
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const selectedPreset = useMemo(
    () => VISUAL_ACTION_PRESETS.find((p) => p.id === actionId) ?? VISUAL_ACTION_PRESETS[0],
    [actionId],
  )

  const compiledVisual = useMemo(
    () =>
      compileVisualTrigger({
        name,
        event_type: eventType,
        weatherCondition: weatherCond,
        actionId,
        color,
        targetWeather,
        cooldown_sec: cooldownSec,
      }),
    [name, eventType, weatherCond, actionId, color, targetWeather, cooldownSec],
  )

  const activeSql = mode === 'visual' ? compiledVisual.sql_action : customSql
  const sqlCheck = useMemo(() => validateSafeWorldSql(activeSql, 6), [activeSql])

  if (!open) return null

  const handleAdd = async () => {
    setErr(null)
    if (!sqlCheck.ok) {
      setErr(sqlCheck.error ?? 'SQL ไม่ผ่านเกณฑ์ความปลอดภัย')
      return
    }
    setSaving(true)
    try {
      const condJson =
        eventType === 'on_weather_change' && weatherCond !== 'any'
          ? JSON.stringify({ weather: weatherCond })
          : '{}'
      await onCreateTrigger({
        name: name.trim() || 'Living Rule',
        event_type: eventType,
        condition_json: mode === 'visual' ? compiledVisual.condition_json : condJson,
        sql_action: activeSql.trim(),
        cooldown_sec: Math.max(3, Math.min(300, cooldownSec)),
      })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <aside className="triggers-drawer glass-strong" aria-label="Living Triggers">
      <div className="drawer-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Cpu size={15} color="#7be8ff" />
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Living Triggers</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--muted)' }}>
              REACTIVE CASTLE RULES · {triggers.length}/12
            </div>
          </div>
        </div>
        <button className="mini-btn" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="btn-row">
        <button
          type="button"
          className={`mini-btn ${mode === 'visual' ? 'active' : ''}`}
          onClick={() => setMode('visual')}
        >
          <Wand2 size={12} /> Visual Rule Builder
        </button>
        <button
          type="button"
          className={`mini-btn ${mode === 'sql' ? 'active' : ''}`}
          onClick={() => {
            setCustomSql(compiledVisual.sql_action)
            setMode('sql')
          }}
        >
          <Code2 size={12} /> SQL Mode
        </button>
      </div>

      {/* Rule Creation Form */}
      <div className="trigger-builder-box">
        <div className="field">
          <label>ชื่อกฎเวทมนตร์</label>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </div>

        <div className="field">
          <label>เมื่อเกิดเหตุการณ์ (Event)</label>
          <select
            value={eventType}
            onChange={(e) => setEventType(e.target.value as TriggerEventType)}
          >
            {TRIGGER_EVENTS.map((ev) => (
              <option key={ev.type} value={ev.type}>
                {ev.thaiLabel} ({ev.type})
              </option>
            ))}
          </select>
        </div>

        {eventType === 'on_weather_change' && (
          <div className="field">
            <label>เงื่อนไขสภาพอากาศ</label>
            <select
              value={weatherCond}
              onChange={(e) => setWeatherCond(e.target.value as WeatherPreset | 'any')}
            >
              <option value="any">ทุกสภาพอากาศ (Any)</option>
              {WEATHER_LIST.map((w) => (
                <option key={w.id} value={w.id}>
                  เฉพาะตอนเปลี่ยนเป็น {w.thaiLabel} ({w.id})
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'visual' ? (
          <>
            <div className="field">
              <label>ให้ปราสาททำอะไร (Action)</label>
              <select
                value={actionId}
                onChange={(e) => {
                  const id = e.target.value as VisualActionId
                  setActionId(id)
                  const p = VISUAL_ACTION_PRESETS.find((x) => x.id === id)
                  if (p) {
                    if (p.defaultColor) setColor(p.defaultColor)
                    if (p.defaultWeather) setTargetWeather(p.defaultWeather)
                    setCooldownSec(p.defaultCooldown)
                  }
                }}
              >
                {VISUAL_ACTION_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.thaiLabel}
                  </option>
                ))}
              </select>
            </div>

            {selectedPreset.needsColor && (
              <div className="field">
                <label>เลือกสี</label>
                <div className="swatch-row">
                  {COLOR_PALETTE.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`swatch ${color === c.id ? 'active' : ''}`}
                      style={{ background: c.hex }}
                      title={c.label}
                      onClick={() => setColor(c.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {selectedPreset.needsWeather && (
              <div className="field">
                <label>เปลี่ยนเป็นสภาพอากาศ</label>
                <select
                  value={targetWeather}
                  onChange={(e) => setTargetWeather(e.target.value as WeatherPreset)}
                >
                  {WEATHER_LIST.filter((w) => !w.lockedKey).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.thaiLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="trigger-sql-preview">
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--cyan)', marginBottom: 4 }}>
                LIVE SQL PREVIEW
              </div>
              <code>{compiledVisual.sql_action}</code>
            </div>
          </>
        ) : (
          <div className="field">
            <label>คำสั่ง SQL Action (อนุญาตเฉพาะ INSERT / UPDATE / DELETE บนตารางโลก)</label>
            <textarea
              rows={3}
              value={customSql}
              onChange={(e) => setCustomSql(e.target.value)}
              style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}
            />
            <div
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                color: sqlCheck.ok ? 'var(--ok)' : 'var(--err)',
              }}
            >
              {sqlCheck.ok ? '✓ Safe World DML Verified' : `⚠ ${sqlCheck.error}`}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <label style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
            Cooldown (วิ):{' '}
            <input
              type="number"
              min={3}
              max={300}
              value={cooldownSec}
              onChange={(e) => setCooldownSec(Number(e.target.value) || 5)}
              style={{ width: 62, marginLeft: 4 }}
            />
          </label>
          <button
            type="button"
            className="pill-btn primary"
            disabled={saving || !sqlCheck.ok || triggers.length >= 12}
            onClick={() => void handleAdd()}
          >
            <Plus size={14} /> เพิ่มกฎนี้
          </button>
        </div>

        {err && <div style={{ fontSize: 12, color: 'var(--err)' }}>⚠ {err}</div>}
      </div>

      {/* Existing Triggers List */}
      <div className="trigger-list">
        {triggers.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', padding: '14px 8px' }}>
            ยังไม่มี Living Trigger บนเกาะนี้ ลองเพิ่มกฎด้านบนเพื่อให้ปราสาทมีชีวิต!
          </div>
        ) : (
          triggers.map((tr) => {
            const evLabel = TRIGGER_EVENTS.find((e) => e.type === tr.event_type)?.thaiLabel ?? tr.event_type
            return (
              <div key={tr.id} className={`trigger-item ${tr.enabled ? '' : 'disabled'}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>{tr.name}</strong>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="mini-btn"
                      title="ทดสอบยิง Trigger ทันที"
                      onClick={() => void onTestFireTrigger(tr)}
                    >
                      <Play size={11} />
                    </button>
                    <button
                      type="button"
                      className={`mini-btn ${tr.enabled ? 'active' : ''}`}
                      title={tr.enabled ? 'ปิดการทำงาน' : 'เปิดการทำงาน'}
                      onClick={() => void onToggleTrigger(tr.id, tr.enabled ? 0 : 1)}
                    >
                      <Power size={11} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn danger"
                      title="ลบกฎนี้"
                      onClick={() => void onDeleteTrigger(tr.id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--warm)' }}>
                  ⚡ {evLabel} · cooldown {tr.cooldown_sec}s
                </div>
                <code className="trigger-item-sql">{tr.sql_action}</code>
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
