import type { CosmeticItem, WorldSnapshot } from '../sql/types'

export const ECONOMY = {
  startingStardust: 120,
  rewardVote: 15,
  dailyVoteCap: 150,
  rewardSubmitChallenge: 50,
  rewardGuestLanternReceived: 10,
  rewardChampionTop1: 300,
  rewardChampionTop2: 200,
  rewardChampionTop3: 120,
} as const

export const STARDUST_SHOP: CosmeticItem[] = [
  {
    key: 'decor:floating_obelisk',
    category: 'decoration',
    kind: 'floating_obelisk',
    label: 'Floating Rune Obelisk',
    thaiLabel: 'เสาหินรูนลอยฟ้า',
    cost: 60,
    rarity: 'rare',
    description: 'เสาหินโบราณ 3 ท่อนลอยแยกเหนือแท่นพร้อมแกนพลังงานคริสตัลหมุนเรืองแสง',
    previewColor: '#7be8ff',
  },
  {
    key: 'roof:crystal',
    category: 'roof',
    kind: 'crystal',
    label: 'Crystal Roof Finish',
    thaiLabel: 'หลังคาคริสตัลเรืองแสง',
    cost: 90,
    rarity: 'rare',
    description: 'วัสดุหลังคาคริสตัลใสสะท้อนแสงจันทร์และแสงเหนือ เพิ่มความหรูให้ทุกปราสาท',
    previewColor: '#5be4ff',
  },
  {
    key: 'roof:aurora_roof',
    category: 'roof',
    kind: 'aurora_roof',
    label: 'Aurora Prism Roof',
    thaiLabel: 'หลังคาออโรร่าเปลี่ยนสี',
    cost: 120,
    rarity: 'legendary',
    description: 'หลังคาเวทมนตร์ไล่เฉดสีเขียวมรกต-ฟ้า-ม่วงที่เปลี่ยนโทนแสงเบา ๆ ตลอดเวลา',
    previewColor: '#66f5c2',
  },
  {
    key: 'decor:rune_ring',
    category: 'decoration',
    kind: 'rune_ring',
    label: 'Arcane Rune Ring',
    thaiLabel: 'วงแหวนรูนลอยรอบเกาะ',
    cost: 150,
    rarity: 'legendary',
    description: 'วงแหวนเวทมนตร์ 2 ชั้นพร้อมอักขระรูนเรืองแสงหมุนสวนทางโอบล้อมเกาะของคุณ',
    previewColor: '#f2c27b',
  },
  {
    key: 'decor:sky_beacon',
    category: 'decoration',
    kind: 'sky_beacon',
    label: 'Celestial Sky Beacon',
    thaiLabel: 'ประภาคารลำแสงขึ้นฟ้า',
    cost: 180,
    rarity: 'legendary',
    description: 'หอประภาคารทองเหลืองยิงลำแสงแนวตั้งพุ่งทะลุเมฆ มองเห็นเด่นชัดจากทะเลเมฆรวม',
    previewColor: '#ffd978',
  },
  {
    key: 'weather:eclipse',
    category: 'weather',
    kind: 'eclipse',
    label: 'Solar Eclipse Sky',
    thaiLabel: 'สภาพอากาศสุริยุปราคา',
    cost: 200,
    rarity: 'legendary',
    description: 'ท้องฟ้าสุริยุปราคาพร้อมวงแหวนโคโรนาสีทองแดง แสงขอบเงาดราม่า และสะเก็ดไฟลอยฟ้า',
    previewColor: '#ff7038',
  },
  {
    key: 'decor:sky_dragon',
    category: 'decoration',
    kind: 'sky_dragon',
    label: 'Astral Sky Dragon',
    thaiLabel: 'มังกรลอยฟ้าบินวนปราสาท',
    cost: 260,
    currency: 'stardust',
    rarity: 'legendary',
    description: 'มังกรแฟนตาซีกระพือปีกบินวนเป็นวงกว้างรอบปราสาทพร้อมเขาและเกล็ดคริสตัลเรืองแสง',
    previewColor: '#c06eff',
  },
  // Phase 2 Premium Island Biomes & Mythic 3D Cosmetics (Astral Gems)
  {
    key: 'biome:crystal',
    category: 'biome',
    kind: 'crystal',
    label: 'Crystal Spire Isle Biome',
    thaiLabel: 'ธีมเกาะคริสตัลเรืองแสง',
    cost: 45,
    currency: 'gems',
    rarity: 'legendary',
    description: 'เปลี่ยนพื้นผิวเกาะและหน้าผาใต้เกาะเป็นคริสตัลสีฟ้าอมม่วงสะท้อนแสงดาว',
    previewColor: '#66f0ff',
  },
  {
    key: 'biome:sakura',
    category: 'biome',
    kind: 'sakura',
    label: 'Sakura Blossom Isle Biome',
    thaiLabel: 'ธีมเกาะซากุระลอยฟ้า',
    cost: 45,
    currency: 'gems',
    rarity: 'legendary',
    description: 'เปลี่ยนเกาะเป็นทุ่งหญ้าชมพูซากุระและหินอ่อนอ่อนละมุน เหมาะกับเกาะของขวัญ',
    previewColor: '#ff9ad5',
  },
  {
    key: 'biome:glacier',
    category: 'biome',
    kind: 'glacier',
    label: 'Frost Glacier Isle Biome',
    thaiLabel: 'ธีมเกาะธารน้ำแข็ง',
    cost: 50,
    currency: 'gems',
    rarity: 'legendary',
    description: 'พื้นหิมะขาวบริสุทธิ์พร้อมผลึกน้ำแข็งใต้ผาสะท้อนแสงออโรร่า',
    previewColor: '#a8e6ff',
  },
  {
    key: 'biome:obsidian',
    category: 'biome',
    kind: 'obsidian',
    label: 'Volcanic Obsidian Biome',
    thaiLabel: 'ธีมเกาะภูเขาไฟออบซิเดียน',
    cost: 55,
    currency: 'gems',
    rarity: 'mythic',
    description: 'ผาหินออบซิเดียนดำเข้มพร้อมรอยแยกเรืองแสงลาวาสีทองแดงใต้เกาะ',
    previewColor: '#ff6b35',
  },
  {
    key: 'decor:star_orrery',
    category: 'decoration',
    kind: 'star_orrery',
    label: 'Starlight Orrery',
    thaiLabel: 'วงแหวนดาราจักรจำลอง',
    cost: 65,
    currency: 'gems',
    rarity: 'legendary',
    description: 'เครื่องจำลองระบบดาวเคราะห์ทองเหลือง-คริสตัลหมุนซ้อน 3 วงโคจรเหนือปราสาท',
    previewColor: '#ffd978',
  },
  {
    key: 'decor:sky_phoenix',
    category: 'decoration',
    kind: 'sky_phoenix',
    label: 'Celestial Sky Phoenix',
    thaiLabel: 'ฟีนิกซ์เพลิงดารา',
    cost: 75,
    currency: 'gems',
    rarity: 'mythic',
    description: 'นกฟีนิกซ์ปีกเพลิงสีทอง-ส้มกระพือปีกบินวนเหนือยอดหอคอยพร้อมประกายไฟ',
    previewColor: '#ff8a3d',
  },
  {
    key: 'decor:astral_whale',
    category: 'decoration',
    kind: 'astral_whale',
    label: 'Astral Cloud Whale',
    thaiLabel: 'วาฬดาราลอยฟ้า',
    cost: 90,
    currency: 'gems',
    rarity: 'mythic',
    description: 'วาฬยักษ์แห่งทะเลเมฆว่ายวนรอบเกาะอย่างสง่างามพร้อมออร่าแสงเหนือ',
    previewColor: '#7be8ff',
  },
]

export function getCosmeticByKey(key: string): CosmeticItem | undefined {
  return STARDUST_SHOP.find((c) => c.key === key)
}

export function isItemUnlocked(itemKey: string | undefined, unlockedItems: readonly string[] | undefined): boolean {
  if (!itemKey) return true
  return Boolean(unlockedItems?.includes(itemKey))
}

export function canPurchaseCosmetic(
  itemKey: string,
  balance: number,
  unlockedItems: readonly string[],
  gemsBalance = 0,
): { ok: boolean; error?: string; item?: CosmeticItem } {
  const item = getCosmeticByKey(itemKey)
  if (!item) return { ok: false, error: 'ไม่พบไอเท็มนี้ในร้าน Stardust' }
  if (unlockedItems.includes(item.key)) return { ok: false, error: 'คุณปลดล็อกไอเท็มนี้ไปแล้ว' }
  const safeBalance = Number.isFinite(balance) ? balance : 0
  const safeGems = Number.isFinite(gemsBalance) ? gemsBalance : 0
  if (item.currency === 'gems') {
    if (safeGems < item.cost) {
      return { ok: false, error: `Astral Gems ไม่พอ (ต้องการ ${item.cost} 💎, มีอยู่ ${safeGems} 💎)` }
    }
    return { ok: true, item }
  }
  if (safeBalance < item.cost) {
    return { ok: false, error: `Stardust ไม่พอ (ต้องการ ${item.cost} ✨, มีอยู่ ${safeBalance} ✨)` }
  }
  return { ok: true, item }
}

const COSMETIC_BY_DECOR = new Map<string, CosmeticItem>(
  STARDUST_SHOP.filter((c) => c.category === 'decoration').map((c) => [c.kind.toLowerCase(), c]),
)
const COSMETIC_BY_ROOF = new Map<string, CosmeticItem>(
  STARDUST_SHOP.filter((c) => c.category === 'roof').map((c) => [c.kind.toLowerCase(), c]),
)
const COSMETIC_BY_WEATHER = new Map<string, CosmeticItem>(
  STARDUST_SHOP.filter((c) => c.category === 'weather').map((c) => [c.kind.toLowerCase(), c]),
)
const COSMETIC_BY_BIOME = new Map<string, CosmeticItem>(
  STARDUST_SHOP.filter((c) => c.category === 'biome').map((c) => [c.kind.toLowerCase(), c]),
)
const COSMETIC_BY_LITERAL = new Map<string, CosmeticItem[]>()
for (const c of STARDUST_SHOP) {
  for (const alias of [c.kind.toLowerCase(), c.key.toLowerCase()]) {
    const list = COSMETIC_BY_LITERAL.get(alias) ?? []
    if (!list.some((existing) => existing.key === c.key)) {
      list.push(c)
    }
    COSMETIC_BY_LITERAL.set(alias, list)
  }
}

/** Extract single-quoted SQL string literals and scrubbed skeleton per SQL statement */
function extractSqlStatementsWithLiterals(rawSql: string): Array<{ literals: string[]; scrubbed: string }> {
  const statements: Array<{ literals: string[]; scrubbed: string }> = []
  let literals: string[] = []
  let scrubbed = ''
  let i = 0
  const n = rawSql.length

  while (i < n) {
    const ch = rawSql[i]
    const next = rawSql[i + 1]

    if (ch === '-' && next === '-') {
      i += 2
      while (i < n && rawSql[i] !== '\n') i++
      scrubbed += ' '
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(rawSql[i] === '*' && rawSql[i + 1] === '/')) i++
      i = i < n ? i + 2 : n
      scrubbed += ' '
      continue
    }
    if (ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch
      scrubbed += ch
      i++
      while (i < n) {
        scrubbed += rawSql[i]
        if (rawSql[i] === close) {
          if (close !== ']' && rawSql[i + 1] === close) {
            scrubbed += rawSql[i + 1]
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
    if (ch === "'") {
      i++
      let val = ''
      while (i < n) {
        if (rawSql[i] === "'") {
          if (rawSql[i + 1] === "'") {
            val += "'"
            i += 2
            continue
          }
          i++
          break
        }
        val += rawSql[i]
        i++
      }
      literals.push(val)
      scrubbed += "''"
      continue
    }
    if (ch === ';') {
      const s = scrubbed.trim()
      if (s || literals.length > 0) statements.push({ literals, scrubbed: s })
      literals = []
      scrubbed = ''
      i++
      continue
    }

    scrubbed += ch
    i++
  }

  const s = scrubbed.trim()
  if (s || literals.length > 0) statements.push({ literals, scrubbed: s })
  return statements
}

/**
 * Scan single-quoted SQL string literals for locked cosmetic identifiers
 * (used for early validation of Living Trigger SQL and Magic Wand output).
 * Disambiguates shared short literals like `'crystal'` (`roof:crystal` vs `biome:crystal`) per statement.
 */
export function findLockedCosmeticsInSql(
  rawSql: string,
  unlockedItems: readonly string[] = [],
): CosmeticItem[] {
  const found = new Map<string, CosmeticItem>()
  const statements = extractSqlStatementsWithLiterals(rawSql)

  for (const stmt of statements) {
    const hasBiomeCtx = /\b(?:world_meta|biome)\b/i.test(stmt.scrubbed)
    const hasRoofCtx = /\b(?:buildings|roof_color)\b/i.test(stmt.scrubbed)

    for (const rawLit of stmt.literals) {
      const val = rawLit.trim().toLowerCase()
      const candidates = COSMETIC_BY_LITERAL.get(val)
      if (!candidates || candidates.length === 0) continue

      for (const item of candidates) {
        if (candidates.length > 1) {
          if (item.category === 'biome' && hasRoofCtx && !hasBiomeCtx) continue
          if (item.category === 'roof' && hasBiomeCtx && !hasRoofCtx) continue
        }
        if (!isItemUnlocked(item.key, unlockedItems)) {
          found.set(item.key, item)
        }
      }
    }
  }
  return Array.from(found.values())
}

/**
 * Inspect an entire world snapshot (weather, biome, decorations, building roofs, and
 * Living Trigger SQL actions) and return every locked Stardust Shop cosmetic
 * that the player has not unlocked yet.
 */
export function findLockedCosmeticsInSnapshot(
  snapshot: WorldSnapshot,
  unlockedItems: readonly string[] = [],
): CosmeticItem[] {
  const locked = new Map<string, CosmeticItem>()
  const recordIfLocked = (item: CosmeticItem | undefined) => {
    if (item && !isItemUnlocked(item.key, unlockedItems)) {
      locked.set(item.key, item)
    }
  }

  const weather = String(snapshot.meta?.weather ?? '').trim().toLowerCase()
  recordIfLocked(COSMETIC_BY_WEATHER.get(weather))

  const biome = String(snapshot.meta?.biome ?? '').trim().toLowerCase()
  recordIfLocked(COSMETIC_BY_BIOME.get(biome))

  for (const d of snapshot.decorations ?? []) {
    recordIfLocked(COSMETIC_BY_DECOR.get(String(d.kind ?? '').trim().toLowerCase()))
  }

  for (const b of snapshot.buildings ?? []) {
    recordIfLocked(COSMETIC_BY_ROOF.get(String(b.roof_color ?? '').trim().toLowerCase()))
  }

  for (const tr of snapshot.triggers ?? []) {
    for (const item of findLockedCosmeticsInSql(tr.sql_action ?? '', unlockedItems)) {
      locked.set(item.key, item)
    }
  }

  return Array.from(locked.values())
}
