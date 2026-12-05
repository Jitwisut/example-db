import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createDbFromTemplate, readSnapshot } from './engine'
import { WORLD_QUOTAS, validateChallengeEntry, validateSafeWorldSql, validateSnapshot } from './validator'

describe('World snapshot quota & integrity validator', () => {
  it('accepts valid starter template snapshots', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    const res = validateSnapshot(snap, [])
    expect(res.ok).toBe(true)
    expect(res.errors).toHaveLength(0)
    expect(res.stats.buildings).toBe(snap.buildings.length)
    db.close()
  })

  it('rejects building overflow, invalid scale, NaN coordinates, and oversized payloads', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'blank_isle')
    const snap = readSnapshot(db)

    // Exceed building quota
    const manyBuildings = Array.from({ length: WORLD_QUOTAS.buildings + 1 }, (_, i) => ({
      id: i + 1,
      island_id: 1,
      name: `Tower ${i}`,
      type: 'tower',
      roof_color: 'red',
      occupied: 1,
      x: 0,
      z: 0,
      rot_y: 0,
      scale: 1,
    }))
    const over = validateSnapshot({ ...snap, buildings: manyBuildings })
    expect(over.ok).toBe(false)
    expect(over.errors.some((e) => e.includes('อาคารเกินโควตา'))).toBe(true)

    // Bad coordinates & scale
    const badBuilding = {
      ...manyBuildings[0],
      x: Number.NaN,
      scale: 4.5,
    }
    const invalid = validateSnapshot({ ...snap, buildings: [badBuilding] })
    expect(invalid.ok).toBe(false)
    expect(invalid.errors.length).toBeGreaterThanOrEqual(2)

    // Oversized action_log payload (> 256 KB)
    const hugeLog = Array.from({ length: 400 }, (_, i) => ({
      seq: i + 1,
      ts: Date.now(),
      source: 'sql' as const,
      summary: 'huge',
      sql_text: 'x'.repeat(1000),
    }))
    const tooBig = validateSnapshot(snap, hugeLog)
    expect(tooBig.ok).toBe(false)
    expect(tooBig.errors.some((e) => e.includes('ขนาดข้อมูลเกินขีดจำกัด'))).toBe(true)
    db.close()
  })

  it('enforces Weekly Build-Off challenge budgets and accepts eclipse weather', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const eclipseValid = validateSnapshot({ ...snap, meta: { ...snap.meta, weather: 'eclipse' } })
    expect(eclipseValid.ok).toBe(true)

    const passBudget = validateChallengeEntry(snap, {
      maxIslands: 3,
      maxBuildings: 15,
      maxDecorations: 25,
      maxLanterns: 15,
    })
    expect(passBudget.ok).toBe(true)

    const failBudget = validateChallengeEntry(snap, {
      maxIslands: 1,
      maxBuildings: 2,
      maxDecorations: 2,
      maxLanterns: 1,
    })
    expect(failBudget.ok).toBe(false)
    expect(failBudget.usage.buildings.over).toBe(true)
    expect(failBudget.usage.decorations.over).toBe(true)
  })

  it('validates safe world DML and rejects DDL/system/unknown-table SQL', () => {
    expect(validateSafeWorldSql("UPDATE lanterns SET color = 'cyan';").ok).toBe(true)
    expect(validateSafeWorldSql("INSERT INTO buildings (island_id, name, type) VALUES (1, 'T', 'tower');").ok).toBe(true)
    expect(validateSafeWorldSql('DROP TABLE islands;').ok).toBe(false)
    expect(validateSafeWorldSql('PRAGMA user_version = 1;').ok).toBe(false)
    expect(validateSafeWorldSql('ATTACH DATABASE "x.db" AS x;').ok).toBe(false)
    expect(validateSafeWorldSql('DELETE FROM users;').ok).toBe(false)
  })

  it('rejects locked Stardust cosmetics in snapshots and SQL when unlockedItems is checked', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const withEclipse = { ...snap, meta: { ...snap.meta, weather: 'eclipse' as const } }
    expect(validateSnapshot(withEclipse, [], { unlockedItems: [] }).ok).toBe(false)
    expect(validateSnapshot(withEclipse, [], { unlockedItems: ['weather:eclipse'] }).ok).toBe(true)

    expect(
      validateSafeWorldSql("INSERT INTO decorations (island_id, kind) VALUES (1, 'sky_dragon');", 6, {
        unlockedItems: [],
      }).ok,
    ).toBe(false)
    expect(
      validateSafeWorldSql("INSERT INTO decorations (island_id, kind) VALUES (1, 'sky_dragon');", 6, {
        unlockedItems: ['decor:sky_dragon'],
      }).ok,
    ).toBe(true)
    // Harmless building name containing the word "Crystal" must not false-positive
    expect(
      validateSafeWorldSql("UPDATE buildings SET name = 'Crystal Keep' WHERE id = 1;", 6, {
        unlockedItems: [],
      }).ok,
    ).toBe(true)

    const withCrystalBiome = { ...snap, meta: { ...snap.meta, biome: 'crystal' as const } }
    expect(validateSnapshot(withCrystalBiome, [], { unlockedItems: [] }).ok).toBe(false)
    expect(validateSnapshot(withCrystalBiome, [], { unlockedItems: ['biome:crystal'] }).ok).toBe(true)
  })

  it('validates 3D Link-in-Bio world_pins and blocks unsafe URL schemes', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const validPins = {
      ...snap,
      pins: [{ id: 1, building_id: snap.buildings[0].id, label: 'Portfolio', url: 'https://example.com/me', icon: 'link' }],
    }
    expect(validateSnapshot(validPins, []).ok).toBe(true)

    const xssPins = {
      ...snap,
      pins: [{ id: 1, building_id: snap.buildings[0].id, label: 'Bad', url: 'javascript:alert(1)', icon: 'link' }],
    }
    expect(validateSnapshot(xssPins, []).ok).toBe(false)

    const httpPins = {
      ...snap,
      pins: [{ id: 1, building_id: snap.buildings[0].id, label: 'Insecure', url: 'http://example.com', icon: 'link' }],
    }
    expect(validateSnapshot(httpPins, []).ok).toBe(false)

    expect(
      validateSafeWorldSql("INSERT INTO world_pins (building_id, label, url) VALUES (1, 'GitHub', 'https://github.com');").ok,
    ).toBe(true)
  })
})
