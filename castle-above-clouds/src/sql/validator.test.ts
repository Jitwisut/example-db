import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createDbFromTemplate, readSnapshot } from './engine'
import { WORLD_QUOTAS, validateSnapshot } from './validator'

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
})
