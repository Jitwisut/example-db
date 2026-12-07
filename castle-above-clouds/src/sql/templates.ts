import type { SqlParam, TemplateId } from './types'

export function sqlLiteral(val: SqlParam): string {
  if (val === null || val === undefined) return 'NULL'
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL'
  return `'${String(val).replace(/'/g, "''")}'`
}

/** Replace positional ? placeholders with escaped SQL literals for replayable action_log entries */
export function interpolateSql(sql: string, params: SqlParam[] = []): string {
  let idx = 0
  let out = ''
  let i = 0
  const n = sql.length

  while (i < n) {
    const ch = sql[i]
    const next = sql[i + 1]

    // Skip single-quoted string literals so '?' inside strings is never replaced
    if (ch === "'") {
      out += ch
      i++
      while (i < n) {
        out += sql[i]
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            out += sql[i + 1]
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      continue
    }

    // Skip line comments
    if (ch === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') {
        out += sql[i++]
      }
      continue
    }

    // Skip block comments
    if (ch === '/' && next === '*') {
      out += '/*'
      i += 2
      while (i < n) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          out += '*/'
          i += 2
          break
        }
        out += sql[i++]
      }
      continue
    }

    if (ch === '?') {
      const val = idx < params.length ? params[idx++] : null
      out += sqlLiteral(val)
      i++
      continue
    }

    out += ch
    i++
  }

  return out
}

export interface TemplateSeed {
  id: TemplateId
  name: string
  thaiName: string
  description: string
  sql: string
}

export const TEMPLATES: Record<TemplateId, TemplateSeed> = {
  starter_keep: {
    id: 'starter_keep',
    name: 'Moonlit Sanctuary',
    thaiName: 'ปราสาทเริ่มต้น (แนะนำ)',
    description: 'เกาะหลักกว้างพร้อมปราสาท หอดูดาว น้ำตก และพื้นที่ว่างให้ต่อเติมได้ทันที',
    sql: `
INSERT INTO world_meta (key, value) VALUES
  ('title', 'Moonlit Sanctuary'),
  ('weather', 'moonlit'),
  ('template', 'starter_keep'),
  ('description', 'ปราสาทลอยฟ้าเหนือทะเลเมฆ');

INSERT INTO islands (id, name, altitude, district, radius, x, z, seed) VALUES
  (1, 'Crown Keep Isle', 1200, 'Citadel', 9.2, 0, 0, 101),
  (2, 'Whispering Crag', 1210, 'Garden',  4.0, 17, -7, 202);

INSERT INTO buildings (id, island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES
  (1, 1, 'Great Keep',     'keep',        'red',   1, 0,   -1.4, 0,    1.0),
  (2, 1, 'Moon Tower',     'tower',       'slate', 1, -3.5, -2.2, 0.4, 1.0),
  (3, 1, 'Star Observatory','observatory','blue',  1, 3.8, -1.8, -0.5, 1.0),
  (4, 1, 'Hearth Cottage', 'cottage',     'green', 1, -3.2, 2.8, 0.35, 1.0),
  (5, 2, 'Sky Windmill',   'windmill',    'cream', 1, 0.2, -0.3, -0.6, 1.0);

INSERT INTO decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES
  (1, 1, 'waterfall',       'cyan',    6.6,  4.8, 0, 0.65, 1.0),
  (2, 1, 'sakura_tree',     'pink',   -5.4,  0.8, 0, 0.2,  1.15),
  (3, 1, 'glow_tree',       'cyan',    5.0,  2.2, 0, 1.1,  1.0),
  (4, 1, 'magic_fountain',  'cyan',    0.0,  3.5, 0, 0,    1.0),
  (5, 1, 'crystal_cluster', 'purple', -5.8, -4.4, 0, 0.5,  1.1),
  (6, 1, 'torch_brazier',   'warm',   -1.4,  1.6, 0, 0,    1.0),
  (7, 1, 'torch_brazier',   'warm',    1.4,  1.6, 0, 0,    1.0),
  (8, 1, 'airship',         'red',     0.0,  0.0, 9.5, 0,  1.0),
  (9, 1, 'fireflies',       'warm',   -2.5,  4.2, 0, 0,    1.0),
  (10, 2, 'flower_garden',  'pink',   -1.6,  1.4, 0, 0.4,  1.0),
  (11, 2, 'hot_air_balloon','gold',    0.0,  0.0, 7.0, 1.5, 1.0);

INSERT INTO residents (id, building_id, name, occupation, age) VALUES
  (1, 1, 'Aurel Vane',   'steward',    54),
  (2, 1, 'Mira Vane',    'astronomer', 49),
  (3, 3, 'Sefa Lune',    'stargazer',  29),
  (4, 4, 'Bram Hollow',  'lamplighter',61),
  (5, 5, 'Hugo Crane',   'miller',     45);

INSERT INTO lanterns (id, building_id, island_id, brightness, active, color, x, z) VALUES
  (1, 1, NULL, 0.85, 1, 'warm',   NULL, NULL),
  (2, 2, NULL, 0.80, 1, 'cyan',   NULL, NULL),
  (3, 3, NULL, 0.90, 1, 'purple', NULL, NULL),
  (4, 4, NULL, 0.75, 1, 'warm',   NULL, NULL),
  (5, NULL, 2, 0.85, 1, 'gold',   2.1,  1.2);

INSERT INTO routes (id, from_island_id, to_island_id, route_type) VALUES
  (1, 1, 2, 'lantern path');
`,
  },

  classic_clouds: {
    id: 'classic_clouds',
    name: 'Castle Above Clouds (Classic)',
    thaiName: 'เมืองคลาสสิก 7 เกาะ',
    description: 'หมู่เกาะลอยฟ้าต้นฉบับทั้ง 7 เกาะ 17 อาคาร พร้อมทดลองคำสั่ง SQL ทุกหมวด',
    sql: `
INSERT INTO world_meta (key, value) VALUES
  ('title', 'Castle Above Clouds'),
  ('weather', 'moonlit'),
  ('template', 'classic_clouds'),
  ('description', 'หมู่เกาะลอยฟ้าต้นฉบับทั้ง 7 เกาะ');

INSERT INTO islands (id, name, altitude, district, radius, x, z, seed) VALUES
  (1, 'Castle Isle',  1200, 'Keep',     9.6,   0,   0, 101),
  (2, 'Ember Rest',   1206, 'Hearth',   3.5,  18,  -7, 202),
  (3, 'Porchlight',   1192, 'Porch',    3.8, -16,   8, 303),
  (4, 'Lantern Rock', 1178, 'Lanterns', 2.6,   9,  17, 404),
  (5, 'Flag Spire',   1224, 'Watch',    2.4,  -9, -17, 505),
  (6, 'Millbrook',    1196, 'Market',   5.4,  25,  11, 606),
  (7, 'Thornwick',    1216, 'Archive',  5.1, -24,  -7, 707);

INSERT INTO buildings (id, island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES
  (1,  1, 'Great Keep',        'keep',    'red',   1,  0.0, -1.6,  0.0,  1.0),
  (2,  1, 'Moon Tower',        'tower',   'red',   1, -3.6, -2.5,  0.4,  1.0),
  (3,  1, 'East Tower',        'tower',   'red',   1,  3.8, -1.4, -0.5,  0.95),
  (4,  1, 'West Tower',        'tower',   'red',   1, -4.4,  1.2,  0.8,  0.9),
  (5,  1, 'Green Hall',        'hall',    'green', 1,  2.8,  2.5, -0.35, 1.0),
  (6,  1, 'Market Stall',      'stall',   'cream', 0, -0.8,  4.4,  0.1,  1.0),
  (7,  1, 'Lamplighter House', 'cottage', 'slate', 1, -3.5,  4.0,  0.45, 0.95),
  (8,  2, 'Ember Cottage',     'cottage', 'red',   1,  0.0,  0.0, -0.6,  1.0),
  (9,  3, 'Porch House',       'house',   'slate', 1,  0.2, -0.2,  0.5,  1.0),
  (10, 5, 'Flag Spire',        'tower',   'red',   0,  0.0,  0.0,  0.2,  0.95),
  (11, 6, 'Mill House',        'house',   'green', 1, -1.2, -1.2, -0.4,  1.0),
  (12, 6, 'Baker''s Rest',     'cottage', 'red',   1,  1.8, -0.6, -0.8,  0.95),
  (13, 6, 'Weaver Cottage',    'cottage', 'slate', 1, -1.4,  1.9,  0.3,  0.95),
  (14, 6, 'Tall Barn',         'barn',    'brown', 0,  1.6,  1.8, -0.2,  0.9),
  (15, 7, 'Scribe Hall',       'hall',    'slate', 1, -0.4, -1.2,  0.5,  0.95),
  (16, 7, 'Thorn Cottage',     'cottage', 'green', 1,  1.6,  1.4,  0.8,  0.95),
  (17, 7, 'Watch Hut',         'cottage', 'brown', 0, -2.0,  1.3,  0.2,  0.85);

INSERT INTO decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES
  (1, 1, 'pine_tree',  'default', -6.2, -0.4, 0, 0.0, 1.1),
  (2, 1, 'pine_tree',  'default',  6.0, -2.5, 0, 1.2, 1.0),
  (3, 1, 'birds',      'default',  0.0,  0.0, 13, 0,  1.0),
  (4, 4, 'crystal_cluster', 'cyan', 0.0, 0.0, 0, 0.4, 1.15);

INSERT INTO residents (id, building_id, name, occupation, age) VALUES
  (1,  1,  'Aurel Vane',  'steward',      58),
  (2,  1,  'Mira Vane',   'astronomer',   54),
  (3,  2,  'Sefa Lune',   'archivist',    31),
  (4,  3,  'Tomas Reed',  'bellkeeper',   46),
  (5,  4,  'Ila Brand',   'cartographer', 29),
  (6,  5,  'Oren Pike',   'cook',         41),
  (7,  5,  'Nell Pike',   'gardener',     38),
  (8,  7,  'Bram Hollow', 'lamplighter',  63),
  (9,  8,  'Rosa Ember',  'potter',       35),
  (10, 9,  'Kit Marlow',  'weaver',       27),
  (11, 9,  'June Marlow', 'weaver',       25),
  (12, 11, 'Hugo Crane',  'miller',       52),
  (13, 12, 'Petra Bloom', 'baker',        44),
  (14, 13, 'Lio Fenn',    'dyer',         33),
  (15, 15, 'Odile Quill', 'scribe',       47),
  (16, 15, 'Yan Quill',   'apprentice',   19),
  (17, 16, 'Wren Thorn',  'herbalist',    36);

INSERT INTO lanterns (id, building_id, island_id, brightness, active, color, x, z) VALUES
  (1,  6,    NULL, 0.80, 1, 'warm',   NULL, NULL),
  (2,  1,    NULL, 0.55, 1, 'warm',   NULL, NULL),
  (3,  9,    NULL, 0.90, 1, 'warm',   NULL, NULL),
  (4,  8,    NULL, 0.70, 1, 'warm',   NULL, NULL),
  (5,  NULL, 4,    0.85, 1, 'cyan',   0.9,  0.4),
  (6,  11,   NULL, 0.60, 1, 'warm',   NULL, NULL),
  (7,  12,   NULL, 0.75, 1, 'warm',   NULL, NULL),
  (8,  15,   NULL, 0.65, 1, 'purple', NULL, NULL),
  (9,  17,   NULL, 0.50, 0, 'warm',   NULL, NULL),
  (10, 7,    NULL, 0.90, 1, 'warm',   NULL, NULL),
  (11, 5,    NULL, 0.70, 1, 'warm',   NULL, NULL);

INSERT INTO routes (id, from_island_id, to_island_id, route_type) VALUES
  (1, 1, 2, 'lantern path'),
  (2, 1, 3, 'timber bridge'),
  (3, 1, 4, 'sky ferry'),
  (4, 1, 5, 'lantern path'),
  (5, 1, 6, 'timber bridge'),
  (6, 1, 7, 'lantern path'),
  (7, 6, 2, 'sky ferry'),
  (8, 7, 5, 'lantern path'),
  (9, 3, 7, 'sky ferry');
`,
  },

  blank_isle: {
    id: 'blank_isle',
    name: 'Untouched Cloud Isle',
    thaiName: 'เกาะเปล่าเริ่มต้นจากศูนย์',
    description: 'เกาะลอยฟ้าโล่งกว้างพร้อมตะเกียง 1 ดวง สำหรับออกแบบอาณาจักรด้วยมือคุณเอง',
    sql: `
INSERT INTO world_meta (key, value) VALUES
  ('title', 'Untouched Cloud Isle'),
  ('weather', 'dawn'),
  ('template', 'blank_isle'),
  ('description', 'เกาะลอยฟ้าแห่งจินตนาการ');

INSERT INTO islands (id, name, altitude, district, radius, x, z, seed) VALUES
  (1, 'Genesis Isle', 1200, 'Sanctuary', 9.0, 0, 0, 309);

INSERT INTO decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES
  (1, 1, 'sakura_tree', 'pink', -4.8, -3.2, 0, 0.3, 1.1),
  (2, 1, 'fireflies',   'warm',  0.0,  0.0, 0, 0.0, 1.0);

INSERT INTO lanterns (id, building_id, island_id, brightness, active, color, x, z) VALUES
  (1, NULL, 1, 0.9, 1, 'warm', 2.8, 2.2);
`,
  },
}
