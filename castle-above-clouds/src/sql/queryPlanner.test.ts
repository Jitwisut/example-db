import { describe, expect, it } from 'vitest'
import { planQuery } from './queryPlanner'

describe('SQL query planner', () => {
  it('plans SELECT, WHERE, ORDER BY, GROUP BY, JOIN, and decorations queries', () => {
    const sel = planQuery('SELECT * FROM decorations;')
    expect(sel.kind).toBe('select')
    if (sel.kind === 'select') expect(sel.table).toBe('decorations')

    const wh = planQuery("SELECT name FROM buildings WHERE roof_color = 'blue';")
    expect(wh.kind).toBe('where')

    const ord = planQuery('SELECT name, altitude FROM islands ORDER BY altitude DESC;')
    expect(ord.kind).toBe('order')

    const grp = planQuery('SELECT roof_color, COUNT(*) FROM buildings GROUP BY roof_color;')
    expect(grp.kind).toBe('group')

    const jn = planQuery(
      'SELECT b.name, i.name FROM buildings b LEFT JOIN islands i ON b.island_id = i.id;',
    )
    expect(jn.kind).toBe('join')
    if (jn.kind === 'join') {
      expect(jn.A).toBe('buildings')
      expect(jn.B).toBe('islands')
      expect(jn.left).toBe(true)
    }

    const mut = planQuery("UPDATE lanterns SET color = 'cyan' WHERE id = 1;")
    expect(mut.kind).toBe('mutation')
  })
})
