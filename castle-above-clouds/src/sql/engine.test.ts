import { SCHEMA_SQL } from './schema'
import { interpolateSql } from './templates'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  createDbFromSnapshot,
  createDbFromTemplate,
  execUiMutation,
  exportSqlScroll,
  readActionLog,
  readSchemaInfo,
  readSnapshot,
  replayActionLog,
  runGuardedStatements,
  runStatements,
} from './engine'

let SQL: SqlJsStatic

beforeAll(async () => {
  SQL = await initSqlJs()
})

describe('SQLite world engine', () => {
  it('creates all 3 starter templates with valid tables and foreign keys', () => {
    for (const id of ['starter_keep', 'classic_clouds', 'blank_isle'] as const) {
      const db = createDbFromTemplate(SQL, id)
      const snap = readSnapshot(db)
      const schema = readSchemaInfo(db)
      expect(schema.map((t) => t.name)).toEqual([
        'islands',
        'buildings',
        'decorations',
        'residents',
        'lanterns',
        'routes',
      ])
      expect(snap.islands.length).toBeGreaterThanOrEqual(1)
      expect(snap.meta.template).toBe(id)
      db.close()
    }
  })

  it('enforces FOREIGN KEY ON DELETE CASCADE and CHECK constraints', () => {
    const db = createDbFromTemplate(SQL, 'starter_keep')
    // Invalid FK must fail
    const badFk = runStatements(
      db,
      "INSERT INTO buildings (island_id, name, type, roof_color) VALUES (999, 'Ghost', 'tower', 'red');",
    )
    expect(badFk.ok).toBe(false)

    // Invalid CHECK constraint (scale > 2.0) must fail
    const badScale = runStatements(
      db,
      "INSERT INTO buildings (island_id, name, type, roof_color, scale) VALUES (1, 'Giant', 'tower', 'red', 9.0);",
    )
    expect(badScale.ok).toBe(false)

    // Deleting island 2 cascades its windmill & decorations
    const del = runStatements(db, 'DELETE FROM islands WHERE id = 2;')
    expect(del.ok).toBe(true)
    const snap = readSnapshot(db)
    expect(snap.buildings.some((b) => b.island_id === 2)).toBe(false)
    expect(snap.decorations.some((d) => d.island_id === 2)).toBe(false)
    db.close()
  })

  it('supports backward-compatible SQL INSERT without explicit x/z coordinates', () => {
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const run = runStatements(
      db,
      "INSERT INTO buildings (island_id, name, type, roof_color) VALUES (1, 'Rune Spire', 'tower', 'purple');",
    )
    expect(run.ok).toBe(true)
    const snap = readSnapshot(db)
    const added = snap.buildings.find((b) => b.name === 'Rune Spire')
    expect(added).toBeDefined()
    expect(added?.x).toBeNull()
    expect(added?.z).toBeNull()
    expect(added?.scale).toBe(1)
    db.close()
  })

  it('records UI mutations in action_log and replays accurately for Time-Lapse and Undo', () => {
    const db = createDbFromTemplate(SQL, 'blank_isle')
    const m1 = execUiMutation(
      db,
      'INSERT INTO buildings (island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?);',
      [1, 'Star Observatory', 'observatory', 'blue', 1.5, -2.0, 0.5, 1.0],
      'วางหอดูดาว',
    )
    expect(m1.ok).toBe(true)

    const m2 = execUiMutation(
      db,
      'INSERT INTO decorations (island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (?, ?, ?, ?, ?, 0, ?, ?);',
      [1, 'waterfall', 'cyan', 6.5, 3.2, 0.4, 1.1],
      'วางน้ำตก',
    )
    expect(m2.ok).toBe(true)

    const m3 = execUiMutation(
      db,
      "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', ?);",
      ['aurora'],
      'เปลี่ยนอากาศเป็นแสงเหนือ',
    )
    expect(m3.ok).toBe(true)

    const log = readActionLog(db)
    expect(log).toHaveLength(3)

    const atStep0 = replayActionLog(SQL, 'blank_isle', log, 0)
    expect(atStep0.buildings).toHaveLength(0)
    expect(atStep0.meta.weather).toBe('dawn')

    const atStep1 = replayActionLog(SQL, 'blank_isle', log, 1)
    expect(atStep1.buildings).toHaveLength(1)
    expect(atStep1.buildings[0].type).toBe('observatory')

    const atStep3 = replayActionLog(SQL, 'blank_isle', log, 3)
    expect(atStep3.buildings).toHaveLength(1)
    expect(atStep3.decorations.some((d) => d.kind === 'waterfall')).toBe(true)
    expect(atStep3.meta.weather).toBe('aurora')

    // Round-trip through createDbFromSnapshot and exportSqlScroll
    const restored = createDbFromSnapshot(SQL, atStep3, log)
    expect(readSnapshot(restored)).toEqual(atStep3)
    expect(exportSqlScroll(atStep3)).toContain("INSERT INTO buildings")
    restored.close()
    db.close()
  })

  it('blocks locked cosmetics executed via SQL Runes (including string concatenation) and rolls back cleanly', () => {
    let db = createDbFromTemplate(SQL, 'starter_keep')
    const initialDecorCount = readSnapshot(db).decorations.length

    // Direct locked decoration + weather insert must fail and roll back
    let res = runGuardedStatements(
      SQL,
      db,
      "INSERT INTO decorations (island_id, kind, color) VALUES (1, 'sky_dragon', 'gold'); INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', 'eclipse');",
      [],
    )
    db = res.db
    expect(res.run.ok).toBe(false)
    expect(res.run.error).toContain('Locked cosmetic item')
    expect(readSnapshot(db).decorations).toHaveLength(initialDecorCount)
    expect(readSnapshot(db).meta.weather).toBe('moonlit')

    // String concatenation bypass attempt ('sky_' || 'dragon') must also fail and roll back
    res = runGuardedStatements(
      SQL,
      db,
      "INSERT INTO decorations (island_id, kind, color) VALUES (1, 'sky_' || 'dragon', 'purple');",
      [],
    )
    db = res.db
    expect(res.run.ok).toBe(false)
    expect(readSnapshot(db).decorations).toHaveLength(initialDecorCount)

    // Locked roof color must fail and roll back
    res = runGuardedStatements(SQL, db, "UPDATE buildings SET roof_color = 'aurora_roof' WHERE id = 1;", [])
    db = res.db
    expect(res.run.ok).toBe(false)
    expect(readSnapshot(db).buildings.find((b) => b.id === 1)?.roof_color).toBe('red')

    // Once legitimately unlocked, SQL Runes allows inserting the item
    res = runGuardedStatements(
      SQL,
      db,
      "INSERT INTO decorations (island_id, kind, color) VALUES (1, 'sky_dragon', 'purple');",
      ['decor:sky_dragon'],
    )
    db = res.db
    expect(res.run.ok).toBe(true)
    expect(readSnapshot(db).decorations.some((d) => d.kind === 'sky_dragon')).toBe(true)
    db.close()
  })
})

it('keeps blueprint content during replay and SQL export', () => {
  const initial = createDbFromTemplate(SQL, 'starter_keep')
  const blueprint = readSnapshot(initial)
  blueprint.buildings[0].name = 'Blueprint tower'
  blueprint.meta.biome = 'crystal'
  blueprint.meta.attribution = '@creator'
  blueprint.pins = [{ id: 1, building_id: blueprint.buildings[0].id, url: 'https://example.org', label: 'Portfolio', icon: 'link' }]
  const undone = replayActionLog(SQL, blueprint, [], 0)
  expect(undone.buildings[0].name).toBe('Blueprint tower')
  const restored = new SQL.Database()
  restored.run(SCHEMA_SQL)
  restored.run(exportSqlScroll(undone))
  expect(readSnapshot(restored)).toEqual(undone)
  initial.close()
  restored.close()
})

it('prevents savepoint collision bypass, unsafe action_log replay, exportSqlScroll comment injection, and literal ? interpolation', () => {
  // HIGH-07: User-created SAVEPOINT cac_unlock_guard must not defeat randomized guard savepoint
  let db = createDbFromTemplate(SQL, 'starter_keep')
  const before = readSnapshot(db).decorations.length
  const spoofed = runGuardedStatements(
    SQL,
    db,
    "BEGIN; INSERT INTO decorations (island_id, kind) VALUES (1, 'sky_dragon'); SAVEPOINT cac_unlock_guard;",
    [],
  )
  db = spoofed.db
  expect(spoofed.run.ok).toBe(false)
  expect(readSnapshot(db).decorations).toHaveLength(before)
  db.close()

  // HIGH-12: replayActionLog ignores tampered DDL entries in action_log
  const replayed = replayActionLog(
    SQL,
    'starter_keep',
    [{ seq: 1, ts: Date.now(), source: 'sql', summary: 'evil', sql_text: 'DROP TABLE buildings;' }],
    1,
  )
  expect(replayed.buildings.length).toBeGreaterThan(0)

  // HIGH-12: exportSqlScroll strips newlines in header comments so title cannot break out of `-- Title:` to inject SQL
  const injectedSnap = {
    ...replayed,
    meta: { ...replayed.meta, title: 'Castle\nDROP TABLE buildings; --' },
  }
  const scroll = exportSqlScroll(injectedSnap)
  expect(scroll.split('\n')[1]).toBe('-- Title: Castle DROP TABLE buildings; --')
  const checkDb = new SQL.Database()
  checkDb.run(SCHEMA_SQL)
  checkDb.run(scroll)
  expect(readSnapshot(checkDb).buildings.length).toBeGreaterThan(0)
  checkDb.close()

  // templates.ts: interpolateSql skips ? inside string literals and comments
  const interp = interpolateSql("UPDATE buildings SET name = 'What?' -- ignore ?\nWHERE id = ?;", [7])
  expect(interp).toContain("name = 'What?'")
  expect(interp).toContain('WHERE id = 7;')
})
