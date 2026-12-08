import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createDbFromTemplate, readSnapshot, runStatements } from '../sql/engine'
import { castMagicWand, compileLocalSpell } from './magicWand'

describe('AI-to-SQL Magic Wand (Tier 1 Local Thai/EN Engine & Safety)', () => {
  it('compiles compound Thai prompts into executable SQLite statements', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    const beforeBuildings = snap.buildings.length

    const spell = compileLocalSpell('สร้างหอคอยสีม่วงล้อมรอบปราสาท 4 ต้น และเปิดโหมดออโรร่า', snap)
    expect(spell.ok).toBe(true)
    expect(spell.tier).toBe('local')
    expect(spell.statementsCount).toBe(5) // 4 towers + 1 weather meta

    const run = runStatements(db, spell.sql)
    expect(run.ok).toBe(true)

    const after = readSnapshot(db)
    expect(after.buildings.length).toBe(beforeBuildings + 4)
    expect(after.buildings.slice(-4).every((b) => b.type === 'tower' && b.roof_color === 'purple')).toBe(true)
    expect(after.meta.weather).toBe('aurora')
    db.close()
  })

  it('compiles English prompts for decorations, roof recolor, and row layouts', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)

    const spell = compileLocalSpell('build 3 blue houses in a row and add 2 sakura trees', snap)
    expect(spell.ok).toBe(true)
    expect(spell.statementsCount).toBe(5)

    const run = runStatements(db, spell.sql)
    expect(run.ok).toBe(true)

    const after = readSnapshot(db)
    const newHouses = after.buildings.filter((b) => b.type === 'house' && b.roof_color === 'blue')
    expect(newHouses.length).toBeGreaterThanOrEqual(3)
    const sakuras = after.decorations.filter((d) => d.kind === 'sakura_tree')
    expect(sakuras.length).toBeGreaterThanOrEqual(2)
    db.close()
  })

  it('blocks locked legendary items until unlocked in Stardust Shop', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const blocked = compileLocalSpell('เพิ่มมังกรฟ้า 1 ตัว', snap, [])
    expect(blocked.ok).toBe(false)
    expect(blocked.error).toContain('ปลดล็อก')

    const allowed = compileLocalSpell('เพิ่มมังกรฟ้า 1 ตัว', snap, ['decor:sky_dragon'])
    expect(allowed.ok).toBe(true)
    expect(allowed.sql).toContain("'sky_dragon'")
  })

  it('falls back cleanly to Local Engine via castMagicWand when no remote endpoint is configured', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const res = await castMagicWand('เปลี่ยนหลังคาทั้งหมดเป็นสีทอง', snap, [])
    expect(res.ok).toBe(true)
    expect(res.tier).toBe('local')
    expect(res.sql).toContain("UPDATE buildings SET roof_color = 'gold'")
  })

  it('does not confuse English substrings like "stone" with the number word "one"', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const spell = compileLocalSpell('build 3 stone towers', snap)
    expect(spell.ok).toBe(true)
    expect(spell.statementsCount).toBe(3)
  })

  it('spawns free crystal_cluster decorations without a false locked crystal-roof warning', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const spell = compileLocalSpell('add 3 crystal clusters', snap, [])
    expect(spell.ok).toBe(true)
    expect(spell.sql).toContain("'crystal_cluster'")
    expect(spell.warning).toBeUndefined()
  })

  it('compiles new Thai and English buildings & decorations without false lock warnings', async () => {
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    const thSpell = compileLocalSpell('สร้างมหาวิหาร 1 แห่ง และสร้างเจดีย์ 1 หลัง และปล่อยโคมลอย 2 ดวง', snap, [])
    expect(thSpell.ok).toBe(true)
    expect(thSpell.sql).toContain("'cathedral'")
    expect(thSpell.sql).toContain("'pagoda'")
    expect(thSpell.sql).toContain("'sky_lanterns'")
    expect(thSpell.warning).toBeUndefined()

    const enSpell = compileLocalSpell('build a lighthouse and add 2 koi ponds and 1 arcane portal', snap, [])
    expect(enSpell.ok).toBe(true)
    expect(enSpell.sql).toContain("'lighthouse'")
    expect(enSpell.sql).toContain("'cherry_pond'")
    expect(enSpell.sql).toContain("'portal_gate'")
    expect(enSpell.warning).toBeUndefined()
  })
})
