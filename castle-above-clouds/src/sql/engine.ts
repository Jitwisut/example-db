import type { Database, SqlJsStatic, SqlValue } from 'sql.js'
import { findLockedCosmeticsInSnapshot } from '../domain/cosmetics'
import { MAPPED_TABLES, SCHEMA_SQL } from './schema'
import { TEMPLATES, interpolateSql, sqlLiteral } from './templates'
import type {
  ActionLogRow,
  BuildingRow,
  DecorationRow,
  IslandBiome,
  IslandRow,
  LanternRow,
  MappedTable,
  QueryResult,
  ResidentRow,
  RouteRow,
  RunResult,
  SqlParam,
  StatementResult,
  TableColumnInfo,
  TableSchemaInfo,
  TemplateId,
  WeatherPreset,
  WorldMeta,
  WorldPinRow,
  WorldSnapshot,
  WorldTriggerRow,
} from './types'
import { VALID_WEATHERS, validateSafeWorldSql } from './validator'

function randomSavepointName(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  return `cac_guard_${rand}`
}

function safeCommentText(raw: string): string {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').trim()
}

function sqlNum(val: unknown, fallback: number): string {
  const n = Number(val)
  return Number.isFinite(n) ? String(n) : String(fallback)
}

const WRITE_SQL =
  /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(?:with\b[\s\S]*?\)\s*)?(?:insert|update|delete|replace)\b/i

function normalizeCell(v: SqlValue): string | number | null {
  if (v instanceof Uint8Array) return `<BLOB ${v.byteLength} bytes>`
  return v
}

export function inTransaction(db: Database): boolean {
  try {
    db.exec('BEGIN')
    db.exec('ROLLBACK')
    return false
  } catch {
    return true
  }
}

export function queryOnce(db: Database, sql: string, params: SqlParam[] = []): QueryResult {
  let stmt
  try {
    stmt = db.prepare(sql)
    stmt.bind(params)
    const columns = stmt.getColumnNames()
    const rows: (string | number | null)[][] = []
    while (stmt.step()) {
      rows.push(stmt.get().map(normalizeCell))
    }
    return { ok: true, columns, rows }
  } catch (err) {
    return {
      ok: false,
      columns: [],
      rows: [],
      error: err instanceof Error ? err.message : String(err),
    }
  } finally {
    stmt?.free()
  }
}

export function runStatements(db: Database, sql: string, maxRows = 400): RunResult {
  const started = performance.now()
  const results: StatementResult[] = []
  try {
    for (const stmt of db.iterateStatements(sql)) {
      const columns = stmt.getColumnNames()
      const stmtSql = stmt.getSQL()
      const write = WRITE_SQL.test(stmtSql)

      if (columns.length === 0) {
        stmt.step()
        results.push({
          sql: stmtSql,
          columns,
          rows: [],
          changes: db.getRowsModified(),
          write,
        })
        continue
      }

      const rows: (string | number | null)[][] = []
      let truncated = false
      while (stmt.step()) {
        if (rows.length >= maxRows) {
          truncated = true
          if (!write) break
          continue
        }
        rows.push(stmt.get().map(normalizeCell))
      }
      const res: StatementResult = { sql: stmtSql, columns, rows, truncated }
      if (write) {
        res.changes = db.getRowsModified()
        res.write = true
      }
      results.push(res)
    }
    return {
      ok: true,
      results,
      inTransaction: inTransaction(db),
      ms: performance.now() - started,
    }
  } catch (err) {
    return {
      ok: false,
      results,
      error: err instanceof Error ? err.message : String(err),
      inTransaction: inTransaction(db),
      ms: performance.now() - started,
    }
  }
}

/**
 * Execute arbitrary SQL statements and verify the resulting database state does
 * not introduce any Stardust Shop cosmetic that the player has not unlocked.
 * Restores the database state completely if a locked item is detected (even via
 * SQL expressions such as `'sky_' || 'dragon'` or triggers).
 */
export function runGuardedStatements(
  SQL: SqlJsStatic,
  db: Database,
  sql: string,
  unlockedItems?: readonly string[],
  maxRows = 400,
): { db: Database; run: RunResult } {
  if (unlockedItems === undefined) {
    return { db, run: runStatements(db, sql, maxRows) }
  }

  const wasInTx = inTransaction(db)
  const savepoint = wasInTx ? randomSavepointName() : ''
  const beforeBytes = wasInTx ? null : db.export()
  const beforeSnap = wasInTx ? readSnapshot(db) : null
  const beforeLog = wasInTx ? readActionLog(db) : null
  if (wasInTx) {
    try {
      db.exec(`SAVEPOINT ${savepoint};`)
    } catch {
      // ignore if savepoint cannot be established
    }
  }

  const run = runStatements(db, sql, maxRows)
  const locked = findLockedCosmeticsInSnapshot(readSnapshot(db), unlockedItems)
  if (locked.length > 0) {
    let restored = db
    if (beforeBytes) {
      db.close()
      restored = new SQL.Database(beforeBytes)
      restored.run('PRAGMA foreign_keys = ON;')
    } else {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint};`)
      } catch {
        if (beforeSnap && beforeLog) {
          db.close()
          restored = createDbFromSnapshot(SQL, beforeSnap, beforeLog)
        }
      }
    }
    return {
      db: restored,
      run: {
        ok: false,
        results: [],
        error: `Locked cosmetic item: ${locked.map((c) => c.key).join(', ')}`,
        inTransaction: inTransaction(restored),
        ms: run.ms,
      },
    }
  }

  if (wasInTx && inTransaction(db)) {
    try {
      db.exec(`RELEASE SAVEPOINT ${savepoint};`)
    } catch {
      // user SQL may have already committed or rolled back
    }
  }

  return { db, run }
}

function rowsToObjects<T>(res: QueryResult): T[] {
  if (!res.ok) return []
  return res.rows.map(
    (row) => Object.fromEntries(res.columns.map((col, i) => [col, row[i]])) as T,
  )
}

export function readMeta(db: Database): WorldMeta {
  const res = queryOnce(db, 'SELECT key, value FROM world_meta')
  const map = new Map<string, string>()
  if (res.ok) {
    for (const [k, v] of res.rows) {
      map.set(String(k), String(v ?? ''))
    }
  }
  const rawWeather = map.get('weather') as WeatherPreset | undefined
  const weather: WeatherPreset =
    rawWeather && VALID_WEATHERS.includes(rawWeather) ? rawWeather : 'moonlit'
  const rawTemplate = map.get('template') as TemplateId | undefined
  const template: TemplateId =
    rawTemplate && rawTemplate in TEMPLATES ? rawTemplate : 'starter_keep'

  const rawBiome = map.get('biome') as IslandBiome | undefined
  const validBiomes: IslandBiome[] = ['meadow', 'crystal', 'sakura', 'obsidian', 'glacier']
  const biome = rawBiome && validBiomes.includes(rawBiome) ? rawBiome : undefined
  const attribution = map.get('attribution') || undefined

  return {
    title: map.get('title') || 'Untitled Sky Castle',
    weather,
    template,
    description: map.get('description') || '',
    ...(biome ? { biome } : {}),
    ...(attribution ? { attribution } : {}),
  }
}

export function readSnapshot(db: Database): WorldSnapshot {
  const pins = rowsToObjects<WorldPinRow>(queryOnce(db, 'SELECT * FROM world_pins ORDER BY id'))
  return {
    meta: readMeta(db),
    islands: rowsToObjects<IslandRow>(queryOnce(db, 'SELECT * FROM islands ORDER BY id')),
    buildings: rowsToObjects<BuildingRow>(queryOnce(db, 'SELECT * FROM buildings ORDER BY id')),
    decorations: rowsToObjects<DecorationRow>(
      queryOnce(db, 'SELECT * FROM decorations ORDER BY id'),
    ),
    residents: rowsToObjects<ResidentRow>(queryOnce(db, 'SELECT * FROM residents ORDER BY id')),
    lanterns: rowsToObjects<LanternRow>(queryOnce(db, 'SELECT * FROM lanterns ORDER BY id')),
    routes: rowsToObjects<RouteRow>(queryOnce(db, 'SELECT * FROM routes ORDER BY id')),
    triggers: rowsToObjects<WorldTriggerRow>(queryOnce(db, 'SELECT * FROM world_triggers ORDER BY id')),
    ...(pins.length > 0 ? { pins } : {}),
  }
}

export function readActionLog(db: Database): ActionLogRow[] {
  return rowsToObjects<ActionLogRow>(
    queryOnce(db, 'SELECT seq, ts, source, summary, sql_text FROM action_log ORDER BY seq'),
  )
}

export function readSchemaInfo(db: Database): TableSchemaInfo[] {
  return MAPPED_TABLES.map((table) => {
    const info = queryOnce(db, `PRAGMA table_info(${table})`)
    const fks = queryOnce(db, `PRAGMA foreign_key_list(${table})`)
    const countRes = queryOnce(db, `SELECT COUNT(*) FROM ${table}`)
    const fkMap = new Map<string, { table: string; to: string }>()
    if (fks.ok) {
      const fromIdx = fks.columns.indexOf('from')
      const tblIdx = fks.columns.indexOf('table')
      const toIdx = fks.columns.indexOf('to')
      for (const r of fks.rows) {
        fkMap.set(String(r[fromIdx]), { table: String(r[tblIdx]), to: String(r[toIdx]) })
      }
    }
    const columns: TableColumnInfo[] = info.ok
      ? info.rows.map((r) => {
          const name = String(r[1])
          return {
            name,
            type: String(r[2] || ''),
            notNull: Number(r[3]) === 1,
            pk: Number(r[5]) > 0,
            fk: fkMap.get(name),
          }
        })
      : []

    return {
      name: table as MappedTable,
      rowCount: Number(countRes.rows[0]?.[0] ?? 0),
      columns,
    }
  })
}

export function createDbFromTemplate(SQL: SqlJsStatic, templateId: TemplateId = 'starter_keep'): Database {
  const db = new SQL.Database()
  db.run(SCHEMA_SQL)
  db.run('PRAGMA foreign_keys = ON;')
  const seed = TEMPLATES[templateId] ?? TEMPLATES.starter_keep
  db.run(seed.sql)
  return db
}

export function createDbFromSnapshot(
  SQL: SqlJsStatic,
  snapshot: WorldSnapshot,
  actionLog: ActionLogRow[] = [],
): Database {
  const db = new SQL.Database()
  db.run(SCHEMA_SQL)
  db.run('PRAGMA foreign_keys = ON;')

  const exec = (sql: string, params: SqlParam[]) => {
    const stmt = db.prepare(sql)
    try {
      stmt.run(params)
    } finally {
      stmt.free()
    }
  }

  db.run('BEGIN')
  try {
    exec('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)', ['title', snapshot.meta?.title ?? 'Untitled Sky Castle'])
    exec('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)', ['weather', snapshot.meta?.weather ?? 'moonlit'])
    exec('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)', ['template', snapshot.meta?.template ?? 'starter_keep'])
    exec('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)', [
      'description',
      snapshot.meta?.description ?? '',
    ])
    if (snapshot.meta?.biome) {
      exec('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)', ['biome', snapshot.meta.biome])
    }
    if (snapshot.meta?.attribution) {
      exec('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)', ['attribution', snapshot.meta.attribution])
    }

    for (const isl of snapshot.islands ?? []) {
      exec(
        'INSERT INTO islands (id, name, altitude, district, radius, x, z, seed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [isl.id, isl.name, isl.altitude, isl.district, isl.radius ?? 5.2, isl.x ?? null, isl.z ?? null, isl.seed ?? 101],
      )
    }
    for (const b of snapshot.buildings ?? []) {
      exec(
        'INSERT INTO buildings (id, island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          b.id,
          b.island_id,
          b.name,
          b.type,
          b.roof_color,
          b.occupied,
          b.x ?? null,
          b.z ?? null,
          b.rot_y ?? 0,
          b.scale ?? 1.0,
        ],
      )
    }
    for (const d of snapshot.decorations ?? []) {
      exec(
        'INSERT INTO decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          d.id,
          d.island_id,
          d.kind,
          d.color ?? 'default',
          d.x ?? null,
          d.z ?? null,
          d.y_offset ?? 0,
          d.rot_y ?? 0,
          d.scale ?? 1.0,
        ],
      )
    }
    for (const r of snapshot.residents ?? []) {
      exec('INSERT INTO residents (id, building_id, name, occupation, age) VALUES (?, ?, ?, ?, ?)', [
        r.id,
        r.building_id,
        r.name,
        r.occupation,
        r.age,
      ])
    }
    for (const l of snapshot.lanterns ?? []) {
      exec(
        'INSERT INTO lanterns (id, building_id, island_id, brightness, active, color, x, z) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [l.id, l.building_id ?? null, l.island_id ?? null, l.brightness, l.active, l.color, l.x ?? null, l.z ?? null],
      )
    }
    for (const rt of snapshot.routes ?? []) {
      exec('INSERT INTO routes (id, from_island_id, to_island_id, route_type) VALUES (?, ?, ?, ?)', [
        rt.id,
        rt.from_island_id,
        rt.to_island_id,
        rt.route_type,
      ])
    }
    for (const tr of snapshot.triggers ?? []) {
      exec(
        'INSERT INTO world_triggers (id, name, event_type, condition_json, sql_action, enabled, cooldown_sec) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          tr.id,
          tr.name,
          tr.event_type,
          tr.condition_json ?? '{}',
          tr.sql_action,
          tr.enabled ?? 1,
          Math.max(3, Math.min(300, Number(tr.cooldown_sec) || 5)),
        ],
      )
    }
    for (const pin of snapshot.pins ?? []) {
      exec(
        'INSERT INTO world_pins (id, building_id, label, url, icon) VALUES (?, ?, ?, ?, ?)',
        [pin.id, pin.building_id, pin.label, pin.url, pin.icon ?? 'link'],
      )
    }
    for (const entry of actionLog) {
      exec('INSERT INTO action_log (ts, source, summary, sql_text) VALUES (?, ?, ?, ?)', [
        entry.ts,
        entry.source,
        entry.summary,
        entry.sql_text,
      ])
    }
    db.run('COMMIT')
  } catch (err) {
    db.run('ROLLBACK')
    db.close()
    throw err
  }
  return db
}

export function appendActionLog(
  db: Database,
  source: ActionLogRow['source'],
  summary: string,
  sqlText: string,
): ActionLogRow {
  const ts = Date.now()
  const stmt = db.prepare('INSERT INTO action_log (ts, source, summary, sql_text) VALUES (?, ?, ?, ?)')
  try {
    stmt.run([ts, source, summary, sqlText])
  } finally {
    stmt.free()
  }
  const idRes = queryOnce(db, 'SELECT last_insert_rowid()')
  const seq = Number(idRes.rows[0]?.[0] ?? 0)
  return { seq, ts, source, summary, sql_text: sqlText }
}

/** Run a parameterized UI mutation, logging the interpolated SQL into action_log for Time-Lapse and Undo */
export function execUiMutation(
  db: Database,
  sql: string,
  params: SqlParam[],
  summary: string,
): { ok: boolean; error?: string; lastInsertId?: number; sqlText: string; logEntry?: ActionLogRow } {
  const sqlText = interpolateSql(sql, params)
  let stmt
  try {
    stmt = db.prepare(sql)
    stmt.run(params)
    const idRes = queryOnce(db, 'SELECT last_insert_rowid()')
    const lastInsertId = Number(idRes.rows[0]?.[0] ?? 0)
    const logEntry = appendActionLog(db, 'ui', summary, sqlText)
    return { ok: true, lastInsertId, sqlText, logEntry }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      sqlText,
    }
  } finally {
    stmt?.free()
  }
}

/** Build a fresh snapshot by replaying the base template + first `stepCount` action_log entries */
export function replayActionLog(
  SQL: SqlJsStatic,
  baseTemplate: TemplateId | WorldSnapshot,
  actionLog: ActionLogRow[],
  stepCount: number,
): WorldSnapshot {
  const tempDb = typeof baseTemplate === 'string'
    ? createDbFromTemplate(SQL, baseTemplate)
    : createDbFromSnapshot(SQL, baseTemplate, [])
  try {
    const limit = Math.max(0, Math.min(stepCount, actionLog.length))
    for (let i = 0; i < limit; i++) {
      const entry = actionLog[i]
      const safe = validateSafeWorldSql(entry?.sql_text ?? '', 25, {
        allowMetaTables: true,
        allowQuotedIdentifiers: true,
      })
      if (!safe.ok) continue
      try {
        tempDb.run(entry.sql_text)
      } catch {
        // Skip invalid historical statement so replay stays resilient
      }
    }
    return readSnapshot(tempDb)
  } finally {
    tempDb.close()
  }
}

/** Export the current world as a readable SQL script (Sky Scroll) */
export function exportSqlScroll(snapshot: WorldSnapshot): string {
  const lines: string[] = [
    `-- Castle Above Clouds · Sky Scroll`,
    `-- Title: ${safeCommentText(snapshot.meta.title)}`,
    `-- Weather: ${safeCommentText(snapshot.meta.weather)}`,
    `PRAGMA foreign_keys = ON;`,
    '',
    `INSERT OR REPLACE INTO world_meta (key, value) VALUES`,
    `  ('title', ${sqlLiteral(snapshot.meta.title)}),`,
    `  ('weather', ${sqlLiteral(snapshot.meta.weather)}),`,
    `  ('template', ${sqlLiteral(snapshot.meta.template)}),`,
    `  ('description', ${sqlLiteral(snapshot.meta.description)});`,
    '',
  ]

  for (const key of ['biome', 'attribution'] as const) {
    const value = snapshot.meta[key]
    if (value) lines.push(`INSERT OR REPLACE INTO world_meta (key, value) VALUES (${sqlLiteral(key)}, ${sqlLiteral(value)});`)
  }

  for (const isl of snapshot.islands ?? []) {
    lines.push(
      `INSERT INTO islands (id, name, altitude, district, radius, x, z, seed) VALUES (${sqlNum(isl.id, 1)}, ${sqlLiteral(isl.name)}, ${sqlNum(isl.altitude, 1200)}, ${sqlLiteral(isl.district)}, ${sqlNum(isl.radius, 5.2)}, ${sqlLiteral(isl.x)}, ${sqlLiteral(isl.z)}, ${sqlNum(isl.seed, 101)});`,
    )
  }
  if (snapshot.buildings?.length) lines.push('')
  for (const b of snapshot.buildings ?? []) {
    lines.push(
      `INSERT INTO buildings (id, island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (${sqlNum(b.id, 1)}, ${sqlNum(b.island_id, 1)}, ${sqlLiteral(b.name)}, ${sqlLiteral(b.type)}, ${sqlLiteral(b.roof_color)}, ${sqlNum(b.occupied, 1)}, ${sqlLiteral(b.x)}, ${sqlLiteral(b.z)}, ${sqlNum(b.rot_y, 0)}, ${sqlNum(b.scale, 1)});`,
    )
  }
  if (snapshot.decorations?.length) lines.push('')
  for (const d of snapshot.decorations ?? []) {
    lines.push(
      `INSERT INTO decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (${sqlNum(d.id, 1)}, ${sqlNum(d.island_id, 1)}, ${sqlLiteral(d.kind)}, ${sqlLiteral(d.color)}, ${sqlLiteral(d.x)}, ${sqlLiteral(d.z)}, ${sqlNum(d.y_offset, 0)}, ${sqlNum(d.rot_y, 0)}, ${sqlNum(d.scale, 1)});`,
    )
  }
  if (snapshot.residents?.length) lines.push('')
  for (const r of snapshot.residents ?? []) {
    lines.push(
      `INSERT INTO residents (id, building_id, name, occupation, age) VALUES (${sqlNum(r.id, 1)}, ${sqlNum(r.building_id, 1)}, ${sqlLiteral(r.name)}, ${sqlLiteral(r.occupation)}, ${sqlNum(r.age, 30)});`,
    )
  }
  if (snapshot.lanterns?.length) lines.push('')
  for (const l of snapshot.lanterns ?? []) {
    lines.push(
      `INSERT INTO lanterns (id, building_id, island_id, brightness, active, color, x, z) VALUES (${sqlNum(l.id, 1)}, ${sqlLiteral(l.building_id)}, ${sqlLiteral(l.island_id)}, ${sqlNum(l.brightness, 0.8)}, ${sqlNum(l.active, 1)}, ${sqlLiteral(l.color)}, ${sqlLiteral(l.x)}, ${sqlLiteral(l.z)});`,
    )
  }
  if (snapshot.routes?.length) lines.push('')
  for (const rt of snapshot.routes ?? []) {
    lines.push(
      `INSERT INTO routes (id, from_island_id, to_island_id, route_type) VALUES (${sqlNum(rt.id, 1)}, ${sqlNum(rt.from_island_id, 1)}, ${sqlNum(rt.to_island_id, 1)}, ${sqlLiteral(rt.route_type)});`,
    )
  }
  if (snapshot.triggers?.length) {
    lines.push('')
    for (const tr of snapshot.triggers) {
      lines.push(
        `INSERT INTO world_triggers (id, name, event_type, condition_json, sql_action, enabled, cooldown_sec) VALUES (${sqlNum(tr.id, 1)}, ${sqlLiteral(tr.name)}, ${sqlLiteral(tr.event_type)}, ${sqlLiteral(tr.condition_json)}, ${sqlLiteral(tr.sql_action)}, ${sqlNum(tr.enabled, 1)}, ${sqlNum(tr.cooldown_sec, 5)});`,
      )
    }
  }
  for (const pin of snapshot.pins ?? []) {
    const values = [pin.id, pin.building_id, pin.label, pin.url, pin.icon].map(sqlLiteral)
    lines.push(`INSERT INTO world_pins (id, building_id, label, url, icon) VALUES (${values.join(', ')});`)
  }
  return lines.join('\n')
}
