import { CircleAlert, CircleCheck, Play, Plus, Power, PowerOff, Trash2, Workflow } from 'lucide-react'
import { useMemo, useState } from 'react'
import { TRIGGER_EVENTS, VISUAL_ACTION_PRESETS, type VisualActionId, compileVisualTrigger } from '../domain/triggers'
import { COLOR_PALETTE } from '../engine/colors'
import { WEATHER_LIST } from '../engine/weather'
import { friendlyError } from '../i18n/errors'
import { triggerEventName, visualActionName, weatherName } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { TriggerEventType, WeatherPreset, WorldTriggerRow } from '../sql/types'
import { validateSafeWorldSql } from '../sql/validator'
import { ConfirmButton, ErrorNote, Field, IconButton, PanelHead, Swatches } from './kit'

interface LivingTriggersDrawerProps {
  open: boolean
  triggers: WorldTriggerRow[]
  unlockedItems?: readonly string[]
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
  unlockedItems = [],
  onClose,
  onCreateTrigger,
  onToggleTrigger,
  onDeleteTrigger,
  onTestFireTrigger,
}: LivingTriggersDrawerProps) {
  const { t, lang } = usePrefs()
  const [mode, setMode] = useState<'visual' | 'sql'>('visual')
  const [name, setName] = useState(() => t('rules.defaultName'))
  const [eventType, setEventType] = useState<TriggerEventType>('on_weather_change')
  const [weatherCond, setWeatherCond] = useState<WeatherPreset | 'any'>('storm')
  const [actionId, setActionId] = useState<VisualActionId>('lantern_color_bright')
  const [color, setColor] = useState('gold')
  const [targetWeather, setTargetWeather] = useState<WeatherPreset>('aurora')
  const [cooldownText, setCooldownText] = useState('5')
  const parsedCooldown = Number(cooldownText)
  const cooldownSec = Number.isFinite(parsedCooldown) ? Math.max(3, Math.min(300, Math.round(parsedCooldown))) : 5
  const [customSql, setCustomSql] = useState("UPDATE lanterns SET active = 1, brightness = 1.0, color = 'cyan';")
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
  const sqlCheck = useMemo(() => validateSafeWorldSql(activeSql, 6, { unlockedItems }), [activeSql, unlockedItems])

  if (!open) return null

  const full = triggers.length >= 12

  const handleAdd = async () => {
    setErr(null)
    if (!sqlCheck.ok) {
      setErr(sqlCheck.error ? friendlyError(sqlCheck.error, t) : t('rules.unsafe'))
      return
    }
    setSaving(true)
    try {
      const condJson =
        eventType === 'on_weather_change' && weatherCond !== 'any' ? JSON.stringify({ weather: weatherCond }) : '{}'
      await onCreateTrigger({
        name: name.trim() || t('rules.defaultName'),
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

  const colorOptions = COLOR_PALETTE.map((c) => ({ id: c.id, hex: c.hex, name: t(`color.${c.id}` as TKey) }))

  return (
    <aside
      className="drawer drawer--right panel"
      aria-labelledby="rules-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="drawer__head">
        <PanelHead
          titleId="rules-title"
          icon={
            <span className="drawer-title-icon">
              <Workflow size={18} aria-hidden="true" />
            </span>
          }
          title={t('rules.title')}
          eyebrow={t('rules.count', { n: triggers.length })}
          onClose={onClose}
        />
      </div>

      <div className="drawer__body">
        <div className="seg seg--block" role="group" aria-label={t('rules.mode')}>
          <button type="button" className="seg__item" aria-pressed={mode === 'visual'} onClick={() => setMode('visual')}>
            {t('rules.visual')}
          </button>
          <button
            type="button"
            className="seg__item"
            aria-pressed={mode === 'sql'}
            onClick={() => {
              setCustomSql(compiledVisual.sql_action)
              setMode('sql')
            }}
          >
            {t('rules.sql')}
          </button>
        </div>

        <div className="stack">
          <Field label={t('rules.name')}>
            {(id) => <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />}
          </Field>

          <Field label={t('rules.when')}>
            {(id) => (
              <select id={id} className="select" value={eventType} onChange={(e) => setEventType(e.target.value as TriggerEventType)}>
                {TRIGGER_EVENTS.map((ev) => (
                  <option key={ev.type} value={ev.type}>
                    {triggerEventName(ev, lang)}
                  </option>
                ))}
              </select>
            )}
          </Field>

          {eventType === 'on_weather_change' ? (
            <Field label={t('rules.weatherCond')}>
              {(id) => (
                <select
                  id={id}
                  className="select"
                  value={weatherCond}
                  onChange={(e) => setWeatherCond(e.target.value as WeatherPreset | 'any')}
                >
                  <option value="any">{t('rules.anyWeather')}</option>
                  {WEATHER_LIST.map((w) => (
                    <option key={w.id} value={w.id}>
                      {weatherName(w, lang)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}

          {mode === 'visual' ? (
            <>
              <Field label={t('rules.then')}>
                {(id) => (
                  <select
                    id={id}
                    className="select"
                    value={actionId}
                    onChange={(e) => {
                      const next = e.target.value as VisualActionId
                      setActionId(next)
                      const p = VISUAL_ACTION_PRESETS.find((x) => x.id === next)
                      if (p) {
                        if (p.defaultColor) setColor(p.defaultColor)
                        if (p.defaultWeather) setTargetWeather(p.defaultWeather)
                        setCooldownText(String(p.defaultCooldown))
                      }
                    }}
                  >
                    {VISUAL_ACTION_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {visualActionName(p, lang)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>

              {selectedPreset.needsColor ? (
                <Swatches label={t('rules.color')} options={colorOptions} value={color} onChange={setColor} />
              ) : null}

              {selectedPreset.needsWeather ? (
                <Field label={t('rules.toWeather')}>
                  {(id) => (
                    <select
                      id={id}
                      className="select"
                      value={targetWeather}
                      onChange={(e) => setTargetWeather(e.target.value as WeatherPreset)}
                    >
                      {WEATHER_LIST.filter((w) => !w.lockedKey).map((w) => (
                        <option key={w.id} value={w.id}>
                          {weatherName(w, lang)}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              ) : null}

              <div className="field">
                <span className="field__label">{t('rules.preview')}</span>
                <pre className="code">{compiledVisual.sql_action}</pre>
              </div>
            </>
          ) : (
            <Field
              label={t('rules.sqlLabel')}
              hint={
                <span className={`row ${sqlCheck.ok ? 'text-ok' : 'text-danger'}`} style={{ gap: '0.35rem' }}>
                  {sqlCheck.ok ? <CircleCheck size={13} aria-hidden="true" /> : <CircleAlert size={13} aria-hidden="true" />}
                  {sqlCheck.ok ? t('rules.safe') : sqlCheck.error ? friendlyError(sqlCheck.error, t) : t('rules.unsafe')}
                </span>
              }
            >
              {(id) => (
                <textarea
                  id={id}
                  className="textarea textarea--code"
                  rows={4}
                  spellCheck={false}
                  value={customSql}
                  onChange={(e) => setCustomSql(e.target.value)}
                />
              )}
            </Field>
          )}
          {mode === 'sql' ? <span className="field__hint">{t('rules.sqlHint')}</span> : null}

          <div className="row-between" style={{ alignItems: 'flex-end' }}>
            <Field label={t('rules.cooldown')}>
              {(id) => (
                <input
                  id={id}
                  className="input num"
                  type="number"
                  min={3}
                  max={300}
                  value={cooldownText}
                  style={{ width: '6rem' }}
                  onChange={(e) => setCooldownText(e.target.value)}
                  onBlur={() => setCooldownText(String(cooldownSec))}
                />
              )}
            </Field>
            <button
              type="button"
              className="btn btn--primary"
              disabled={saving || !sqlCheck.ok || full}
              aria-busy={saving}
              onClick={() => void handleAdd()}
            >
              <Plus size={16} aria-hidden="true" /> {full ? t('rules.full') : t('rules.add')}
            </button>
          </div>

          {err ? <ErrorNote>{err}</ErrorNote> : null}
        </div>

        <hr className="divider" />

        <div className="list">
          {triggers.length === 0 ? (
            <div className="empty-state">{t('rules.empty')}</div>
          ) : (
            triggers.map((tr) => {
              const ev = TRIGGER_EVENTS.find((e) => e.type === tr.event_type)
              const evLabel = ev ? triggerEventName(ev, lang) : tr.event_type
              return (
                <div key={tr.id} className="box stack-sm" style={{ opacity: tr.enabled ? 1 : 0.7 }}>
                  <div className="row-between" style={{ flexWrap: 'nowrap' }}>
                    <div className="grow">
                      <div style={{ fontWeight: 600, fontSize: 'var(--fs-sm)' }}>
                        {tr.name} {!tr.enabled ? <span className="chip">{t('rules.off')}</span> : null}
                      </div>
                      <div className="field__hint">{t('rules.meta', { event: evLabel, n: tr.cooldown_sec })}</div>
                    </div>
                    <div className="row" style={{ gap: '0.25rem', flexWrap: 'nowrap' }}>
                      <IconButton label={t('rules.test')} icon={Play} size="sm" onClick={() => void onTestFireTrigger(tr)} />
                      <IconButton
                        label={tr.enabled ? t('rules.disable') : t('rules.enable')}
                        icon={tr.enabled ? Power : PowerOff}
                        size="sm"
                        pressed={Boolean(tr.enabled)}
                        onClick={() => void onToggleTrigger(tr.id, tr.enabled ? 0 : 1)}
                      />
                      <ConfirmButton
                        className="icon-btn icon-btn--sm btn--danger"
                        ariaLabel={t('rules.delete')}
                        confirmText=""
                        onConfirm={() => void onDeleteTrigger(tr.id)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </ConfirmButton>
                    </div>
                  </div>
                  <code className="code" style={{ maxHeight: '5rem' }}>
                    {tr.sql_action}
                  </code>
                </div>
              )
            })
          )}
        </div>
      </div>
    </aside>
  )
}
