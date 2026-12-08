import { findLockedCosmeticsInSnapshot, findLockedCosmeticsInSql } from '../domain/cosmetics'
import type {
  ActionLogRow,
  ChallengeBudget,
  TriggerEventType,
  WeatherPreset,
  WorldSnapshot,
  WorldStats,
} from './types'

export const WORLD_QUOTAS = {
  islands: 12,
  buildings: 60,
  decorations: 120,
  lanterns: 80,
  residents: 120,
  routes: 40,
  triggers: 12,
  maxPayloadBytes: 256 * 1024, // 256 KB
} as const

export const VALID_TRIGGER_EVENTS: readonly TriggerEventType[] = [
  'on_visit',
  'on_lantern_click',
  'on_weather_change',
  'on_timer_15s',
  'on_guest_lantern',
] as const

const CORE_SQL_TABLES = new Set([
  'world_meta',
  'islands',
  'buildings',
  'decorations',
  'residents',
  'lanterns',
  'routes',
])

const META_SQL_TABLES = new Set(['world_triggers', 'world_pins'])

const FORBIDDEN_SQL_KEYWORDS =
  /\b(drop|alter|attach|detach|pragma[a-z0-9_]*|vacuum|create|reindex|recursive|zeroblob|randomblob|load_extension|sqlite_[a-z0-9_]*|action_log)\b/i

const FORBIDDEN_TRIGGER_EXPRESSIONS =
  /\|\||\b(?:char|unicode|hex|unhex|concat|concat_ws|printf|format|replace|substr|substring|trim|ltrim|rtrim|json[a-z0-9_]*)\s*\(|(?:^|[^a-z0-9_])[xX]'/i

const META_TABLE_MENTION = /\b(?:world_pins|world_triggers)\b/i

/**
 * Detect SQLite comma-joins inside any FROM clause (including after subqueries or JOIN ... ON)
 * while ignoring commas inside function arguments, IN (...), USING (...), or CTE lists.
 */
function hasFromCommaJoin(scrubbed: string): boolean {
  const tokenRe = /\(|\)|,|\b[a-z_][a-z0-9_]*\b/gi
  const clauseEnd = new Set([
    'where',
    'group',
    'having',
    'order',
    'limit',
    'union',
    'intersect',
    'except',
    'window',
    'returning',
    'set',
    'values',
  ])
  const fromDepths: number[] = []
  let depth = 0
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(scrubbed)) !== null) {
    const tok = m[0].toLowerCase()
    if (tok === '(') {
      depth++
      continue
    }
    if (tok === ')') {
      while (fromDepths.length > 0 && fromDepths[fromDepths.length - 1] >= depth) {
        fromDepths.pop()
      }
      depth = Math.max(0, depth - 1)
      continue
    }
    const activeFromDepth = fromDepths.length > 0 ? fromDepths[fromDepths.length - 1] : -1
    if (tok === 'from') {
      if (activeFromDepth !== depth) fromDepths.push(depth)
      continue
    }
    if (tok === ',' && activeFromDepth === depth) {
      return true
    }
    if (activeFromDepth === depth && clauseEnd.has(tok)) {
      fromDepths.pop()
    }
  }
  return false
}

const ALLOWED_STATEMENT_START = /^(?:insert|update|delete|select|with)\b/i

export interface SafeSqlCheck {
  ok: boolean
  error?: string
  statements: string[]
}

export interface LexedSqlStatement {
  raw: string
  scrubbed: string
  hasQuotedIdentifiers: boolean
}

/**
 * Full SQLite-aware lexer that strips comments, splits statements on top-level semicolons,
 * and respects `'...'`, `"..."`, `` `...` ``, and `[...]` quoting so quoted identifiers
 * containing `'` or `;` can never desynchronize statement splitting or scrubbing.
 */
export function lexSqlStatements(rawSql: string): { statements: LexedSqlStatement[]; error?: string } {
  const statements: LexedSqlStatement[] = []
  let rawBuf = ''
  let scrubbedBuf = ''
  let hasQuotedIdentifiers = false
  let i = 0
  const n = rawSql.length

  while (i < n) {
    const ch = rawSql[i]
    const next = rawSql[i + 1]

    // Line comment --
    if (ch === '-' && next === '-') {
      i += 2
      while (i < n && rawSql[i] !== '\n') i++
      rawBuf += ' '
      scrubbedBuf += ' '
      continue
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2
      let closed = false
      while (i < n) {
        if (rawSql[i] === '*' && rawSql[i + 1] === '/') {
          i += 2
          closed = true
          break
        }
        i++
      }
      if (!closed) return { statements: [], error: 'พบ comment /* ที่ยังไม่ปิด' }
      rawBuf += ' '
      scrubbedBuf += ' '
      continue
    }

    // Single-quoted string literal
    if (ch === "'") {
      rawBuf += "'"
      scrubbedBuf += "''"
      i++
      let closed = false
      while (i < n) {
        if (rawSql[i] === "'") {
          if (rawSql[i + 1] === "'") {
            rawBuf += "''"
            i += 2
            continue
          }
          rawBuf += "'"
          i++
          closed = true
          break
        }
        rawBuf += rawSql[i]
        i++
      }
      if (!closed) return { statements: [], error: 'พบเครื่องหมายคำพูดเดี่ยวที่ยังไม่ปิด' }
      continue
    }

    // Double-quoted, backtick, or bracketed SQLite identifiers
    if (ch === '"' || ch === '`' || ch === '[') {
      hasQuotedIdentifiers = true
      const close = ch === '[' ? ']' : ch
      rawBuf += ch
      scrubbedBuf += ch
      i++
      let closed = false
      while (i < n) {
        const cur = rawSql[i]
        rawBuf += cur
        scrubbedBuf += cur
        if (cur === close) {
          if (close !== ']' && rawSql[i + 1] === close) {
            rawBuf += rawSql[i + 1]
            scrubbedBuf += rawSql[i + 1]
            i += 2
            continue
          }
          i++
          closed = true
          break
        }
        i++
      }
      if (!closed) return { statements: [], error: 'พบชื่อคอลัมน์/ตารางที่ยังไม่ปิดเครื่องหมาย' }
      continue
    }

    if (ch === ';') {
      const r = rawBuf.trim()
      const s = scrubbedBuf.trim()
      if (r) statements.push({ raw: r, scrubbed: s, hasQuotedIdentifiers })
      rawBuf = ''
      scrubbedBuf = ''
      hasQuotedIdentifiers = false
      i++
      continue
    }

    rawBuf += ch
    scrubbedBuf += ch
    i++
  }

  const r = rawBuf.trim()
  const s = scrubbedBuf.trim()
  if (r) statements.push({ raw: r, scrubbed: s, hasQuotedIdentifiers })
  return { statements }
}

/** Strip SQL comments and split by semicolons while respecting all SQLite string & identifier quotes */
export function splitSqlStatements(rawSql: string): string[] {
  const lexed = lexSqlStatements(rawSql)
  if (lexed.error) return []
  return lexed.statements.map((s) => s.raw)
}

export interface SafeSqlOptions {
  unlockedItems?: readonly string[]
  /** Allow `world_pins` and `world_triggers` (only for trusted action_log replay, never triggers/AI wand) */
  allowMetaTables?: boolean
  /** Allow quoted identifiers (", `, [) (only for action_log replay, never triggers/AI wand) */
  allowQuotedIdentifiers?: boolean
}

/** Validate that SQL generated by Magic Wand or Living Triggers only performs safe DML on world tables */
export function validateSafeWorldSql(
  rawSql: string,
  maxStatements = 25,
  opts?: SafeSqlOptions,
): SafeSqlCheck {
  const lexed = lexSqlStatements(rawSql)
  if (lexed.error) {
    return { ok: false, error: lexed.error, statements: [] }
  }
  const statements = lexed.statements.map((s) => s.raw)
  if (statements.length === 0) {
    return { ok: false, error: 'ไม่มีคำสั่ง SQL ให้ทำงาน', statements: [] }
  }
  if (statements.length > maxStatements) {
    return {
      ok: false,
      error: `คำสั่ง SQL ยาวเกินกำหนด (${statements.length}/${maxStatements} statements)`,
      statements,
    }
  }

  for (const { scrubbed, hasQuotedIdentifiers } of lexed.statements) {
    if (!opts?.allowQuotedIdentifiers && hasQuotedIdentifiers) {
      return {
        ok: false,
        error: 'ไม่อนุญาตให้ใช้เครื่องหมายอ้างอิงชื่อพิเศษ (", `, []) ในคำสั่งอัตโนมัติ',
        statements,
      }
    }
    if (FORBIDDEN_SQL_KEYWORDS.test(scrubbed)) {
      return {
        ok: false,
        error: 'ไม่อนุญาตให้ใช้คำสั่ง DDL/ระบบ (DROP, ALTER, ATTACH, PRAGMA, CREATE, VACUUM, RECURSIVE)',
        statements,
      }
    }
    if (!opts?.allowMetaTables && META_TABLE_MENTION.test(scrubbed)) {
      return {
        ok: false,
        error: 'ไม่อนุญาตให้เข้าถึงตารางระบบ world_pins หรือ world_triggers ในคำสั่งอัตโนมัติ',
        statements,
      }
    }
    if (!opts?.allowMetaTables && FORBIDDEN_TRIGGER_EXPRESSIONS.test(scrubbed)) {
      return {
        ok: false,
        error: 'ไม่อนุญาตให้ใช้นิพจน์แปลงข้อความ (||, char, hex, replace, printf, json, X\'...\') ในคำสั่งอัตโนมัติ',
        statements,
      }
    }
    if (!ALLOWED_STATEMENT_START.test(scrubbed.trim())) {
      return {
        ok: false,
        error: 'อนุญาตเฉพาะคำสั่ง INSERT, UPDATE, DELETE หรือ SELECT เท่านั้น',
        statements,
      }
    }

    // Collect non-recursive CTE names declared in this statement (valid for READ targets only)
    const cteNames = new Set<string>()
    for (const m of scrubbed.matchAll(
      /(?:\bwith\b|,)\s*([a-z_][a-z0-9_]*)\s*(?:\([^)]*\))?\s+as\s+(?:(?:not\s+)?materialized\s+)?\(/gi,
    )) {
      const cte = m[1].toLowerCase()
      if (META_SQL_TABLES.has(cte)) {
        return {
          ok: false,
          error: `ไม่อนุญาตให้ตั้งชื่อ CTE เป็น "${cte}"`,
          statements,
        }
      }
      cteNames.add(cte)
    }

    // Reject parenthesized non-subquery table references (e.g. `FROM (world_pins)`, `JOIN (sqlite_master)`)
    if (/\b(?:from|join)\s*\(\s*(?!select\b)/i.test(scrubbed)) {
      return {
        ok: false,
        error: 'ไม่อนุญาตให้ใช้วงเล็บครอบชื่อตารางใน FROM/JOIN',
        statements,
      }
    }

    // Block comma-joins anywhere in FROM clauses (table, subquery, or post-JOIN ON)
    if (hasFromCommaJoin(scrubbed)) {
      return {
        ok: false,
        error: 'ไม่อนุญาตให้ใช้ comma-join ใน FROM กรุณาใช้ JOIN แบบชัดเจน',
        statements,
      }
    }

    // Write targets (INTO / UPDATE / DELETE FROM) must NEVER be satisfied by CTE name poisoning
    const writeMatches = scrubbed.matchAll(
      /\b(?:into|update(?:\s+or\s+\w+)?|delete\s+from)\s+["`[]?([a-z_][a-z0-9_]*)["`\]]?(?:\s*\.\s*["`[]?([a-z_][a-z0-9_]*)["`\]]?)?/gi,
    )
    for (const m of writeMatches) {
      if (m[2]) {
        return {
          ok: false,
          error: 'ไม่อนุญาตให้อ้างอิงชื่อ schema ข้ามฐานข้อมูล',
          statements,
        }
      }
      const tbl = m[1].toLowerCase()
      const allowedWrite =
        CORE_SQL_TABLES.has(tbl) || (Boolean(opts?.allowMetaTables) && META_SQL_TABLES.has(tbl))
      if (!allowedWrite) {
        return {
          ok: false,
          error: `ไม่อนุญาตให้เขียนข้อมูลลงตาราง "${tbl}"`,
          statements,
        }
      }
    }

    // Read targets (FROM / JOIN) may reference allowed world tables or locally declared CTEs
    const readMatches = scrubbed.matchAll(
      /\b(?:from|join)\s+["`[]?([a-z_][a-z0-9_]*)["`\]]?(?:\s*\.\s*["`[]?([a-z_][a-z0-9_]*)["`\]]?)?/gi,
    )
    for (const m of readMatches) {
      if (m[2]) {
        return {
          ok: false,
          error: 'ไม่อนุญาตให้อ้างอิงชื่อ schema ข้ามฐานข้อมูล',
          statements,
        }
      }
      const tbl = m[1].toLowerCase()
      const allowedRead =
        CORE_SQL_TABLES.has(tbl) ||
        cteNames.has(tbl) ||
        (Boolean(opts?.allowMetaTables) && META_SQL_TABLES.has(tbl))
      if (!allowedRead) {
        return {
          ok: false,
          error: `ไม่อนุญาตให้เข้าถึงตาราง "${tbl}"`,
          statements,
        }
      }
    }
  }

  if (opts?.unlockedItems !== undefined) {
    const locked = findLockedCosmeticsInSql(rawSql, opts.unlockedItems)
    if (locked.length > 0) {
      return {
        ok: false,
        error: `Locked cosmetic item: ${locked.map((c) => c.key).join(', ')}`,
        statements,
      }
    }
  }

  return { ok: true, statements }
}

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
  const islands = snapshot.islands ?? []
  const maxAltitude =
    islands.length === 0
      ? 0
      : islands.reduce((max, isl) => {
          const alt = Number(isl.altitude)
          const safe = Number.isFinite(alt) ? alt : 1200
          return Math.max(max, safe)
        }, -Infinity)
  return {
    islands: islands.length,
    buildings: (snapshot.buildings ?? []).length,
    decorations: (snapshot.decorations ?? []).length,
    residents: (snapshot.residents ?? []).length,
    lanterns: (snapshot.lanterns ?? []).length,
    routes: (snapshot.routes ?? []).length,
    triggers: snapshot.triggers?.length ?? 0,
    maxAltitude: Number.isFinite(maxAltitude) ? maxAltitude : 0,
  }
}

function isFiniteOrNull(v: number | null | undefined): boolean {
  return v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v))
}

export function validateSnapshot(
  snapshot: WorldSnapshot,
  actionLog: ActionLogRow[] = [],
  opts?: { unlockedItems?: readonly string[] },
): ValidationResult {
  const errors: string[] = []
  const stats = computeWorldStats(snapshot)

  const trimmedTitle = String(snapshot.meta?.title ?? '').trim()
  if (!trimmedTitle) {
    errors.push('กรุณาตั้งชื่อเกาะก่อนบันทึก')
  } else if (trimmedTitle.length > 60) {
    errors.push('ชื่อเกาะยาวเกินกำหนด (สูงสุด 60 ตัวอักษร)')
  }
  if (!VALID_WEATHERS.includes(snapshot.meta.weather)) {
    errors.push(`สภาพอากาศไม่ถูกต้อง: ${snapshot.meta.weather}`)
  }
  if (opts?.unlockedItems !== undefined) {
    const locked = findLockedCosmeticsInSnapshot(snapshot, opts.unlockedItems)
    if (locked.length > 0) {
      errors.push(`Locked cosmetic item: ${locked.map((c) => c.key).join(', ')}`)
    }
  }

  if (stats.islands === 0) errors.push('ต้องมีอย่างน้อย 1 เกาะในโลก')
  if (stats.islands > WORLD_QUOTAS.islands) errors.push(`จำนวนเกาะเกินโควตา (${stats.islands}/${WORLD_QUOTAS.islands})`)
  if (stats.buildings > WORLD_QUOTAS.buildings) errors.push(`จำนวนอาคารเกินโควตา (${stats.buildings}/${WORLD_QUOTAS.buildings})`)
  if (stats.decorations > WORLD_QUOTAS.decorations) errors.push(`จำนวนของตกแต่งเกินโควตา (${stats.decorations}/${WORLD_QUOTAS.decorations})`)
  if (stats.lanterns > WORLD_QUOTAS.lanterns) errors.push(`จำนวนตะเกียงเกินโควตา (${stats.lanterns}/${WORLD_QUOTAS.lanterns})`)
  if (stats.residents > WORLD_QUOTAS.residents) errors.push(`จำนวนผู้อยู่อาศัยเกินโควตา (${stats.residents}/${WORLD_QUOTAS.residents})`)
  if (stats.routes > WORLD_QUOTAS.routes) errors.push(`จำนวนเส้นทางเกินโควตา (${stats.routes}/${WORLD_QUOTAS.routes})`)
  if ((stats.triggers ?? 0) > WORLD_QUOTAS.triggers) {
    errors.push(`จำนวน Living Triggers เกินโควตา (${stats.triggers}/${WORLD_QUOTAS.triggers})`)
  }
  for (const tr of snapshot.triggers ?? []) {
    if (!VALID_TRIGGER_EVENTS.includes(tr.event_type)) {
      errors.push(`Trigger #${tr.id} มีชนิดเหตุการณ์ไม่ถูกต้อง (${tr.event_type})`)
    }
    const sqlCheck = validateSafeWorldSql(tr.sql_action, 6, { unlockedItems: opts?.unlockedItems })
    if (!sqlCheck.ok) {
      errors.push(`Trigger "${tr.name}" มีคำสั่ง SQL ที่ไม่ปลอดภัย: ${sqlCheck.error}`)
    }
  }

  for (const isl of snapshot.islands ?? []) {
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

  for (const b of snapshot.buildings ?? []) {
    if (!isFiniteOrNull(b.x) || !isFiniteOrNull(b.z) || !Number.isFinite(b.rot_y)) {
      errors.push(`อาคาร #${b.id} มีพิกัดหรือมุมหมุนไม่ถูกต้อง`)
    }
    if (!Number.isFinite(b.scale) || b.scale < 0.5 || b.scale > 2.0) {
      errors.push(`อาคาร #${b.id} มีขนาดนอกช่วง (0.5–2.0)`)
    }
  }

  for (const d of snapshot.decorations ?? []) {
    if (!isFiniteOrNull(d.x) || !isFiniteOrNull(d.z) || !Number.isFinite(d.y_offset) || !Number.isFinite(d.rot_y)) {
      errors.push(`ของตกแต่ง #${d.id} มีพิกัดไม่ถูกต้อง`)
    }
    if (!Number.isFinite(d.scale) || d.scale < 0.4 || d.scale > 2.5) {
      errors.push(`ของตกแต่ง #${d.id} มีขนาดนอกช่วง (0.4–2.5)`)
    }
  }

  const pins = snapshot.pins ?? []
  if (pins.length > 12) {
    errors.push(`จำนวนหมุดลิงก์เกินโควตา (${pins.length}/12)`)
  }
  for (const pin of pins) {
    const label = String(pin.label ?? '').trim()
    const url = String(pin.url ?? '').trim()
    if (!label || label.length > 40) {
      errors.push(`หมุดลิงก์ #${pin.id} ต้องมีชื่อ 1–40 ตัวอักษร`)
    }
    if (url.length > 240 || !/^https:\/\/[^\s"'<>]+$/i.test(url)) {
      errors.push(`หมุดลิงก์ #${pin.id} ต้องใช้ URL ที่ขึ้นต้นด้วย https:// เท่านั้น`)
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
