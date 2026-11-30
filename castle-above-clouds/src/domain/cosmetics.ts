import type { CosmeticItem } from '../sql/types'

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
    rarity: 'legendary',
    description: 'มังกรแฟนตาซีกระพือปีกบินวนเป็นวงกว้างรอบปราสาทพร้อมเขาและเกล็ดคริสตัลเรืองแสง',
    previewColor: '#c06eff',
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
): { ok: boolean; error?: string; item?: CosmeticItem } {
  const item = getCosmeticByKey(itemKey)
  if (!item) return { ok: false, error: 'ไม่พบไอเท็มนี้ในร้าน Stardust' }
  if (unlockedItems.includes(item.key)) return { ok: false, error: 'คุณปลดล็อกไอเท็มนี้ไปแล้ว' }
  if (balance < item.cost) {
    return { ok: false, error: `Stardust ไม่พอ (ต้องการ ${item.cost} ✨, มีอยู่ ${balance} ✨)` }
  }
  return { ok: true, item }
}
