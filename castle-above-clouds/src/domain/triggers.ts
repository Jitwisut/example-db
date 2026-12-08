import { sqlLiteral } from '../sql/templates'
import type { TriggerEventType, WeatherPreset, WorldTriggerRow } from '../sql/types'
import { validateSafeWorldSql } from '../sql/validator'

export interface TriggerEventOption {
  type: TriggerEventType
  label: string
  thaiLabel: string
  description: string
  supportsWeatherCondition?: boolean
}

export const TRIGGER_EVENTS: TriggerEventOption[] = [
  {
    type: 'on_visit',
    label: 'Visitor Arrives',
    thaiLabel: 'เมื่อมีผู้เยี่ยมชมเข้าเกาะ',
    description: 'ทำงานทันทีเมื่อเปิดเกาะในโหมดเยี่ยมชม หรือเมื่อกดทดสอบ',
  },
  {
    type: 'on_lantern_click',
    label: 'Lantern Clicked',
    thaiLabel: 'เมื่อคลิกตะเกียงบนเกาะ',
    description: 'ทำงานเมื่อผู้เล่นหรือผู้เยี่ยมชมคลิกตะเกียงใดก็ได้บนเกาะ',
  },
  {
    type: 'on_weather_change',
    label: 'Weather Changes',
    thaiLabel: 'เมื่อสภาพอากาศเปลี่ยน',
    description: 'ทำงานเมื่อเปลี่ยนสภาพอากาศ (ระบุเงื่อนไขเฉพาะอากาศได้)',
    supportsWeatherCondition: true,
  },
  {
    type: 'on_guest_lantern',
    label: 'Guest Lantern Released',
    thaiLabel: 'เมื่อมีแขกปล่อยโคมอวยพร',
    description: 'ทำงานเมื่อผู้เยี่ยมชมปล่อยโคมอวยพรดวงใหม่ให้เกาะของคุณ',
  },
  {
    type: 'on_timer_15s',
    label: 'Every 15 Seconds',
    thaiLabel: 'วนอัตโนมัติทุก 15 วินาที',
    description: 'ทำงานเป็นจังหวะทุก 15 วินาที เหมาะกับแสงไฟเปลี่ยนสีอัตโนมัติ',
  },
]

export type VisualActionId =
  | 'lantern_color_bright'
  | 'lantern_cycle_aurora'
  | 'roof_recolor_all'
  | 'weather_switch'
  | 'spawn_fireflies'
  | 'brighten_all_lanterns'

export interface VisualActionPreset {
  id: VisualActionId
  thaiLabel: string
  description: string
  defaultEvent: TriggerEventType
  defaultWeatherCond?: WeatherPreset | 'any'
  needsColor?: boolean
  needsWeather?: boolean
  defaultColor?: string
  defaultWeather?: WeatherPreset
  defaultCooldown: number
}

export const VISUAL_ACTION_PRESETS: VisualActionPreset[] = [
  {
    id: 'lantern_color_bright',
    thaiLabel: 'เปิดตะเกียงทั้งหมดเป็นสีที่เลือก (สว่างสุด)',
    description: 'เปิดไฟตะเกียงทุกดวงบนเกาะให้สว่าง 100% พร้อมเปลี่ยนสีตามต้องการ',
    defaultEvent: 'on_weather_change',
    defaultWeatherCond: 'storm',
    needsColor: true,
    defaultColor: 'gold',
    defaultCooldown: 5,
  },
  {
    id: 'lantern_cycle_aurora',
    thaiLabel: 'สลับสีตะเกียงเป็นจังหวะรุ้ง/ออโรร่า',
    description: 'หมุนเปลี่ยนสีตะเกียงทุกดวงระหว่างทอง → ฟ้า → ม่วง → ชมพู',
    defaultEvent: 'on_lantern_click',
    defaultCooldown: 3,
  },
  {
    id: 'roof_recolor_all',
    thaiLabel: 'เปลี่ยนสีหลังคาอาคารทั้งเกาะ',
    description: 'ย้อมสีหลังคาทุกอาคารให้เข้ากับเหตุการณ์ที่เกิดขึ้น',
    defaultEvent: 'on_visit',
    needsColor: true,
    defaultColor: 'purple',
    defaultCooldown: 8,
  },
  {
    id: 'weather_switch',
    thaiLabel: 'สลับสภาพอากาศของเกาะ',
    description: 'เปลี่ยนท้องฟ้าและบรรยากาศของเกาะอัตโนมัติ',
    defaultEvent: 'on_guest_lantern',
    needsWeather: true,
    defaultWeather: 'aurora',
    defaultCooldown: 10,
  },
  {
    id: 'spawn_fireflies',
    thaiLabel: 'เสกหิ่งห้อยเรืองแสงลอยเพิ่ม (จำกัดสูงสุด 8)',
    description: 'ปล่อยฝูงหิ่งห้อยรอบปราสาทเมื่อเกิดเหตุการณ์สำคัญ',
    defaultEvent: 'on_guest_lantern',
    needsColor: true,
    defaultColor: 'gold',
    defaultCooldown: 15,
  },
  {
    id: 'brighten_all_lanterns',
    thaiLabel: 'กระพริบปลุกตะเกียงทั้งหมดให้สว่าง 100%',
    description: 'เปิดไฟตะเกียงทุกดวงและตั้งความสว่างสูงสุด',
    defaultEvent: 'on_timer_15s',
    defaultCooldown: 15,
  },
]

export interface VisualTriggerDraft {
  name: string
  event_type: TriggerEventType
  weatherCondition?: WeatherPreset | 'any'
  actionId: VisualActionId
  color?: string
  targetWeather?: WeatherPreset
  cooldown_sec: number
}

/** Compile a Visual Rule Builder draft into safe SQLite DML + condition JSON */
export function compileVisualTrigger(draft: VisualTriggerDraft): {
  name: string
  event_type: TriggerEventType
  condition_json: string
  sql_action: string
  cooldown_sec: number
} {
  const color = draft.color || 'gold'
  const weather = draft.targetWeather || 'aurora'
  const conditionObj: Record<string, string> = {}
  if (draft.event_type === 'on_weather_change' && draft.weatherCondition && draft.weatherCondition !== 'any') {
    conditionObj.weather = draft.weatherCondition
  }

  let sql = ''
  switch (draft.actionId) {
    case 'lantern_color_bright':
      sql = `UPDATE lanterns SET active = 1, brightness = 1.0, color = ${sqlLiteral(color)};`
      break
    case 'lantern_cycle_aurora':
      sql = `UPDATE lanterns SET active = 1, brightness = 0.95, color = CASE color WHEN 'warm' THEN 'cyan' WHEN 'gold' THEN 'cyan' WHEN 'cyan' THEN 'purple' WHEN 'purple' THEN 'pink' ELSE 'gold' END;`
      break
    case 'roof_recolor_all':
      sql = `UPDATE buildings SET roof_color = ${sqlLiteral(color)};`
      break
    case 'weather_switch':
      sql = `INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', ${sqlLiteral(weather)});`
      break
    case 'spawn_fireflies':
      sql = `INSERT INTO decorations (island_id, kind, color, x, z, y_offset, rot_y, scale) SELECT id, 'fireflies', ${sqlLiteral(color)}, 0.0, 0.0, 3.8, 0, 1.0 FROM islands WHERE (SELECT COUNT(*) FROM decorations WHERE kind = 'fireflies') < 8 LIMIT 1;`
      break
    case 'brighten_all_lanterns':
      sql = `UPDATE lanterns SET active = 1, brightness = CASE WHEN brightness >= 0.95 THEN 0.55 ELSE 1.0 END;`
      break
  }

  return {
    name: draft.name.trim() || 'Living Rule',
    event_type: draft.event_type,
    condition_json: JSON.stringify(conditionObj),
    sql_action: sql,
    cooldown_sec: Math.max(3, Math.min(300, Math.round(draft.cooldown_sec || 5))),
  }
}

export interface TriggerEventContext {
  weather?: WeatherPreset
}

export function triggerMatchesCondition(
  trigger: WorldTriggerRow,
  ctx: TriggerEventContext = {},
  ignoreCondition = false,
): boolean {
  if (!trigger.enabled) return false
  if (ignoreCondition) return true
  if (trigger.event_type === 'on_weather_change') {
    try {
      const cond = JSON.parse(trigger.condition_json || '{}') as { weather?: string }
      if (cond.weather && cond.weather !== 'any') {
        return Boolean(ctx.weather) && cond.weather === ctx.weather
      }
    } catch {
      // malformed JSON condition -> treat as match-any
    }
  }
  return true
}

export interface FiredTriggerOutcome {
  trigger: WorldTriggerRow
  ok: boolean
  error?: string
}

/**
 * Runtime manager for Living Triggers with per-trigger cooldown throttling and anti-recursion guard.
 */
export class TriggerRuntime {
  private lastFiredAt = new Map<number, number>()
  private executing = false

  resetCooldowns() {
    this.lastFiredAt.clear()
  }

  isExecuting(): boolean {
    return this.executing
  }

  async dispatch(
    eventType: TriggerEventType,
    triggers: readonly WorldTriggerRow[],
    executor: (sql: string, trigger: WorldTriggerRow) => Promise<{ ok: boolean; error?: string }>,
    ctx: TriggerEventContext = {},
    opts: { ignoreCooldown?: boolean; ignoreCondition?: boolean; now?: number } = {},
  ): Promise<FiredTriggerOutcome[]> {
    if (this.executing) return []
    const now = opts.now ?? Date.now()
    const eligible = triggers.filter(
      (t) => t.event_type === eventType && triggerMatchesCondition(t, ctx, Boolean(opts.ignoreCondition)),
    )
    if (eligible.length === 0) return []

    const outcomes: FiredTriggerOutcome[] = []
    this.executing = true
    try {
      for (const tr of eligible) {
        const cooldownMs = Math.max(3, Number(tr.cooldown_sec) || 5) * 1000
        const prev = this.lastFiredAt.get(tr.id)
        if (!opts.ignoreCooldown && prev !== undefined && now - prev < cooldownMs) {
          continue
        }
        const safety = validateSafeWorldSql(tr.sql_action, 6)
        if (!safety.ok) {
          outcomes.push({ trigger: tr, ok: false, error: safety.error })
          continue
        }
        this.lastFiredAt.set(tr.id, now)
        try {
          const res = await executor(tr.sql_action, tr)
          outcomes.push({ trigger: tr, ok: res.ok, error: res.error })
        } catch (err) {
          outcomes.push({
            trigger: tr,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }
    } finally {
      this.executing = false
    }
    return outcomes
  }
}
