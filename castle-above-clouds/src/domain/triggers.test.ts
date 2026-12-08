import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createDbFromTemplate, readSnapshot, runStatements } from '../sql/engine'
import type { WorldTriggerRow } from '../sql/types'
import { TriggerRuntime, compileVisualTrigger } from './triggers'

describe('Living Triggers (Visual Compiler, Cooldown Runtime & SQLite Execution)', () => {
  it('compiles visual rule drafts into executable safe SQL and fires on matching weather', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')

    const compiled = compileVisualTrigger({
      name: 'พายุปลุกตะเกียงทอง',
      event_type: 'on_weather_change',
      weatherCondition: 'storm',
      actionId: 'lantern_color_bright',
      color: 'gold',
      cooldown_sec: 5,
    })

    const trigger: WorldTriggerRow = {
      id: 1,
      ...compiled,
      enabled: 1,
    }

    const runtime = new TriggerRuntime()
    // Should NOT fire on dawn
    const skip = await runtime.dispatch(
      'on_weather_change',
      [trigger],
      async (sql) => ({ ok: runStatements(db, sql).ok }),
      { weather: 'dawn' },
      { now: 10_000 },
    )
    expect(skip).toHaveLength(0)

    // SHOULD fire on storm
    const fired = await runtime.dispatch(
      'on_weather_change',
      [trigger],
      async (sql) => ({ ok: runStatements(db, sql).ok }),
      { weather: 'storm' },
      { now: 10_000 },
    )
    expect(fired).toHaveLength(1)
    expect(fired[0].ok).toBe(true)

    const snap = readSnapshot(db)
    expect(snap.lanterns.every((l) => l.color === 'gold' && l.brightness === 1)).toBe(true)

    // Should be throttled by 5s cooldown if fired again 2s later
    const throttled = await runtime.dispatch(
      'on_weather_change',
      [trigger],
      async (sql) => ({ ok: runStatements(db, sql).ok }),
      { weather: 'storm' },
      { now: 12_000 },
    )
    expect(throttled).toHaveLength(0)

    // Fires again after cooldown passes (6s later)
    const firedAgain = await runtime.dispatch(
      'on_weather_change',
      [trigger],
      async (sql) => ({ ok: runStatements(db, sql).ok }),
      { weather: 'storm' },
      { now: 16_000 },
    )
    expect(firedAgain).toHaveLength(1)
    db.close()
  })

  it('rejects dangerous DDL inside a tampered trigger at runtime', async () => {
    const runtime = new TriggerRuntime()
    const badTrigger: WorldTriggerRow = {
      id: 9,
      name: 'Evil',
      event_type: 'on_visit',
      condition_json: '{}',
      sql_action: 'DROP TABLE buildings;',
      enabled: 1,
      cooldown_sec: 3,
    }
    let executed = false
    const outcomes = await runtime.dispatch('on_visit', [badTrigger], async () => {
      executed = true
      return { ok: true }
    })
    expect(executed).toBe(false)
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0].ok).toBe(false)
  })

  it('does not match weather-conditioned triggers when ctx.weather is undefined unless ignoreCondition is set, and isolates executor errors', async () => {
    const runtime = new TriggerRuntime()
    const weatherTrig: WorldTriggerRow = {
      id: 11,
      name: 'Storm only',
      event_type: 'on_weather_change',
      condition_json: JSON.stringify({ weather: 'storm' }),
      sql_action: "UPDATE lanterns SET color = 'blue';",
      enabled: 1,
      cooldown_sec: 3,
    }
    const skipped = await runtime.dispatch('on_weather_change', [weatherTrig], async () => ({ ok: true }), {}, { now: 1000 })
    expect(skipped).toHaveLength(0)

    const forced = await runtime.dispatch(
      'on_weather_change',
      [weatherTrig],
      async () => ({ ok: true }),
      {},
      { now: 1000, ignoreCondition: true },
    )
    expect(forced).toHaveLength(1)
    expect(forced[0].ok).toBe(true)

    // Throwing executor in trigger 1 must not abort trigger 2
    const t1: WorldTriggerRow = { ...weatherTrig, id: 21, event_type: 'on_visit', condition_json: '{}' }
    const t2: WorldTriggerRow = { ...weatherTrig, id: 22, event_type: 'on_visit', condition_json: '{}' }
    let calls = 0
    const results = await runtime.dispatch(
      'on_visit',
      [t1, t2],
      async () => {
        calls++
        if (calls === 1) throw new Error('boom')
        return { ok: true }
      },
      {},
      { now: 5000 },
    )
    expect(results).toHaveLength(2)
    expect(results[0].ok).toBe(false)
    expect(results[1].ok).toBe(true)
  })
})
