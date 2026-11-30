import type { ActionLogRow, ChallengeBudget, WeatherPreset, WorldSnapshot, WorldStats } from './types'

export const WORLD_QUOTAS = {
  islands: 12,
  buildings: 60,
  decorations: 120,
  lanterns: 80,
  residents: 120,
  routes: 40,
  maxPayloadBytes: 256 * 1024, // 256 KB
} as const

export const VALID_WEATHERS: readonly WeatherPreset[] = [
  'moonlit',
  'dawn',
  'sunset',
  'storm',
  'aurora',
  'snow',
  'eclipse',
] as const

export interface ValidationResult {
  ok: boolean
  errors: string[]
  stats: WorldStats
  payloadBytes: number
}

export interface ChallengeBudgetReport {
  ok: boolean
  errors: string[]
  usage: {
    islands: { used: number; max: number; over: boolean }
    buildings: { used: number; max: number; over: boolean }
    decorations: { used: number; max: number; over: boolean }
    lanterns: { used: number; max: number; over: boolean }
  }
}

export function computeWorldStats(snapshot: WorldSnapshot): WorldStats {
  const maxAltitude = snapshot.islands.reduce(
    (max, isl) => Math.max(max, Number(isl.altitude) || 1200),
    1200,
  )
  return {
    islands: snapshot.islands.length,
    buildings: snapshot.buildings.length,
    decorations: snapshot.decorations.length,
    residents: snapshot.residents.length,
    lanterns: snapshot.lanterns.length,
    routes: snapshot.routes.length,
    maxAltitude,
  }
}

function isFiniteOrNull(v: number | null | undefined): boolean {
  return v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v))
}

export function validateSnapshot(
  snapshot: WorldSnapshot,
  actionLog: ActionLogRow[] = [],
): ValidationResult {
  const errors: string[] = []
  const stats = computeWorldStats(snapshot)

  if (!snapshot.meta.title.trim()) {
    errors.push('กรุณาตั้งชื่อเกาะก่อนบันทึก')
  }
  if (!VALID_WEATHERS.includes(snapshot.meta.weather)) {
    errors.push(`สภาพอากาศไม่ถูกต้อง: ${snapshot.meta.weather}`)
  }

  if (stats.islands === 0) errors.push('ต้องมีอย่างน้อย 1 เกาะในโลก')
  if (stats.islands > WORLD_QUOTAS.islands) errors.push(`จำนวนเกาะเกินโควตา (${stats.islands}/${WORLD_QUOTAS.islands})`)
  if (stats.buildings > WORLD_QUOTAS.buildings) errors.push(`จำนวนอาคารเกินโควตา (${stats.buildings}/${WORLD_QUOTAS.buildings})`)
  if (stats.decorations > WORLD_QUOTAS.decorations) errors.push(`จำนวนของตกแต่งเกินโควตา (${stats.decorations}/${WORLD_QUOTAS.decorations})`)
  if (stats.lanterns > WORLD_QUOTAS.lanterns) errors.push(`จำนวนตะเกียงเกินโควตา (${stats.lanterns}/${WORLD_QUOTAS.lanterns})`)
  if (stats.residents > WORLD_QUOTAS.residents) errors.push(`จำนวนผู้อยู่อาศัยเกินโควตา (${stats.residents}/${WORLD_QUOTAS.residents})`)
  if (stats.routes > WORLD_QUOTAS.routes) errors.push(`จำนวนเส้นทางเกินโควตา (${stats.routes}/${WORLD_QUOTAS.routes})`)

  for (const isl of snapshot.islands) {
    if (!Number.isFinite(isl.altitude) || isl.altitude < 900 || isl.altitude > 2000) {
      errors.push(`เกาะ #${isl.id} มีค่า altitude นอกช่วง (900–2000 m)`)
    }
    if (!Number.isFinite(isl.radius) || isl.radius < 2 || isl.radius > 12) {
      errors.push(`เกาะ #${isl.id} มีรัศมีนอกช่วง (2–12)`)
    }
    if (!isFiniteOrNull(isl.x) || !isFiniteOrNull(isl.z)) {
      errors.push(`เกาะ #${isl.id} มีพิกัดไม่ถูกต้อง`)
    }
  }

  for (const b of snapshot.buildings) {
    if (!isFiniteOrNull(b.x) || !isFiniteOrNull(b.z) || !Number.isFinite(b.rot_y)) {
      errors.push(`อาคาร #${b.id} มีพิกัดหรือมุมหมุนไม่ถูกต้อง`)
    }
    if (!Number.isFinite(b.scale) || b.scale < 0.5 || b.scale > 2.0) {
      errors.push(`อาคาร #${b.id} มีขนาดนอกช่วง (0.5–2.0)`)
    }
  }

  for (const d of snapshot.decorations) {
    if (!isFiniteOrNull(d.x) || !isFiniteOrNull(d.z) || !Number.isFinite(d.y_offset) || !Number.isFinite(d.rot_y)) {
      errors.push(`ของตกแต่ง #${d.id} มีพิกัดไม่ถูกต้อง`)
    }
    if (!Number.isFinite(d.scale) || d.scale < 0.4 || d.scale > 2.5) {
      errors.push(`ของตกแต่ง #${d.id} มีขนาดนอกช่วง (0.4–2.5)`)
    }
  }

  const payloadStr = JSON.stringify({ snapshot, action_log: actionLog })
  const payloadBytes = new TextEncoder().encode(payloadStr).byteLength
  if (payloadBytes > WORLD_QUOTAS.maxPayloadBytes) {
    errors.push(`ขนาดข้อมูลเกินขีดจำกัด (${Math.round(payloadBytes / 1024)} KB / ${WORLD_QUOTAS.maxPayloadBytes / 1024} KB)`)
  }

  return { ok: errors.length === 0, errors, stats, payloadBytes }
}

/** Validate a world snapshot against a Weekly Build-Off's strict fair budget caps */
export function validateChallengeEntry(
  snapshot: WorldSnapshot,
  budget: ChallengeBudget,
): ChallengeBudgetReport {
  const stats = computeWorldStats(snapshot)
  const errors: string[] = []

  const islands = { used: stats.islands, max: budget.maxIslands, over: stats.islands > budget.maxIslands }
  const buildings = { used: stats.buildings, max: budget.maxBuildings, over: stats.buildings > budget.maxBuildings }
  const decorations = {
    used: stats.decorations,
    max: budget.maxDecorations,
    over: stats.decorations > budget.maxDecorations,
  }
  const lanterns = { used: stats.lanterns, max: budget.maxLanterns, over: stats.lanterns > budget.maxLanterns }

  if (stats.buildings === 0) errors.push('ต้องสร้างอาคารอย่างน้อย 1 หลังก่อนส่งเข้าประกวด')
  if (islands.over) errors.push(`เกาะเกินงบแข่งขัน (${islands.used}/${islands.max})`)
  if (buildings.over) errors.push(`อาคารเกินงบแข่งขัน (${buildings.used}/${buildings.max})`)
  if (decorations.over) errors.push(`ของตกแต่งเกินงบแข่งขัน (${decorations.used}/${decorations.max})`)
  if (lanterns.over) errors.push(`ตะเกียงเกินงบแข่งขัน (${lanterns.used}/${lanterns.max})`)

  return {
    ok: errors.length === 0,
    errors,
    usage: { islands, buildings, decorations, lanterns },
  }
}
