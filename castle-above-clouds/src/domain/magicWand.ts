import { isItemUnlocked } from './cosmetics'
import { sqlLiteral } from '../sql/templates'
import type {
  BuildingType,
  DecorationKind,
  MagicSpellResult,
  WeatherPreset,
  WorldSnapshot,
} from '../sql/types'
import { validateSafeWorldSql } from '../sql/validator'

export interface QuickSpellChip {
  id: string
  label: string
  prompt: string
}

export const QUICK_SPELL_CHIPS: QuickSpellChip[] = [
  {
    id: 'ring-towers',
    label: 'หอคอย 4 ต้นรอบปราสาท',
    prompt: 'สร้างหอคอยสีม่วงล้อมรอบปราสาท 4 ต้น และเปิดโหมดออโรร่า',
  },
  {
    id: 'sakura-garden',
    label: 'สวนซากุระ + หิ่งห้อย',
    prompt: 'ปลูกต้นซากุระ 5 ต้นรอบเกาะ พร้อมวางหิ่งห้อย 3 จุด และน้ำพุเวทมนตร์ 1 แห่ง',
  },
  {
    id: 'storm-fortress',
    label: 'ป้อมพายุ + ตะเกียงทอง',
    prompt: 'เปิดโหมดพายุ และเปลี่ยนตะเกียงทั้งหมดเป็นสีทองสว่างสุด',
  },
  {
    id: 'sky-fleet',
    label: 'กองเรือเหาะ + บอลลูน',
    prompt: 'เพิ่มเรือเหาะ 2 ลำ และบอลลูนสีชมพู 2 ลูกลอยรอบเกาะ',
  },
  {
    id: 'royal-gold',
    label: 'หลังคาทองทั้งเมือง',
    prompt: 'เปลี่ยนหลังคาอาคารทั้งหมดเป็นสีทอง และเพิ่มชาวเมือง 4 คน',
  },
  {
    id: 'snow-village',
    label: 'หมู่บ้านหิมะ + ต้นสน',
    prompt: 'เปิดโหมดหิมะ พร้อมสร้างบ้าน 3 หลังเป็นแถว และต้นสน 6 ต้น',
  },
]

interface BuildingSpec {
  type: BuildingType
  defaultName: string
  defaultRoof: string
  patterns: RegExp[]
}

const BUILDING_SPECS: BuildingSpec[] = [
  { type: 'cathedral', defaultName: 'Grand Cathedral', defaultRoof: 'blue', patterns: [/มหาวิหาร|โบสถ์ใหญ่|\bcathedrals?\b|\bchurches?\b/i] },
  { type: 'clock_tower', defaultName: 'Clock Tower', defaultRoof: 'slate', patterns: [/หอนาฬิกา|\bclock[_\s]?towers?\b|\bbelfr(?:y|ies)\b/i] },
  { type: 'wizard_tower', defaultName: 'Wizard Tower', defaultRoof: 'purple', patterns: [/หอคอยจอมเวท|หอเวทมนตร์|\bwizard[_\s]?towers?\b|\bmage[_\s]?towers?\b/i] },
  { type: 'library', defaultName: 'Arcane Library', defaultRoof: 'gold', patterns: [/หอสมุด|ห้องสมุด|\blibrar(?:y|ies)\b|\barchives?\b/i] },
  { type: 'tavern', defaultName: 'Cloud Tavern', defaultRoof: 'brown', patterns: [/โรงเตี๊ยม|ร้านเหล้า|โรงแรม|\btaverns?\b|\binns?\b/i] },
  { type: 'blacksmith', defaultName: 'Sky Forge', defaultRoof: 'red', patterns: [/โรงตีเหล็ก|เตาหลอม|\bblacksmiths?\b|\bforges?\b|\bsmith(?:y|ies)\b/i] },
  { type: 'greenhouse', defaultName: 'Conservatory', defaultRoof: 'cyan', patterns: [/เรือนกระจก|\bgreenhouses?\b|\bconservator(?:y|ies)\b/i] },
  { type: 'pagoda', defaultName: 'Sky Pagoda', defaultRoof: 'red', patterns: [/เจดีย์|ปราสาทญี่ปุ่น|\bpagodas?\b|\btemples?\b/i] },
  { type: 'pavilion', defaultName: 'Royal Gazebo', defaultRoof: 'gold', patterns: [/ศาลา|\bpavilions?\b|\bgazebos?\b/i] },
  { type: 'lighthouse', defaultName: 'Cloud Lighthouse', defaultRoof: 'red', patterns: [/ประภาคารเมฆ|ประภาคาร|\blighthouses?\b/i] },
  { type: 'dock', defaultName: 'Skyship Dock', defaultRoof: 'blue', patterns: [/ท่าเรือเหาะ|ท่าเรือ|\bdocks?\b|\bpiers?\b/i] },
  { type: 'bastion', defaultName: 'Corner Bastion', defaultRoof: 'slate', patterns: [/ป้อมมุม|ป้อมปราการ|\bbastions?\b|\bfortress(?:es)?\b/i] },
  { type: 'keep', defaultName: 'Grand Keep', defaultRoof: 'red', patterns: [/ปราสาทหลัก|ปราสาทใหญ่|ป้อมกลาง|\bkeeps?\b|\bcitadels?\b|\bcastles?\b/i] },
  { type: 'observatory', defaultName: 'Star Observatory', defaultRoof: 'blue', patterns: [/หอดูดาว|\bobservator(?:y|ies)\b/i] },
  { type: 'windmill', defaultName: 'Cloud Windmill', defaultRoof: 'brown', patterns: [/กังหันลม|กังหัน|\bwindmills?\b/i] },
  { type: 'gatehouse', defaultName: 'Sky Gatehouse', defaultRoof: 'slate', patterns: [/ประตูเมือง|ซุ้มประตูปราสาท|\bgatehouses?\b/i] },
  { type: 'tower', defaultName: 'Watch Tower', defaultRoof: 'slate', patterns: [/หอคอย|หอสังเกตการณ์|\btowers?\b|\bspires?\b/i] },
  { type: 'hall', defaultName: 'Banquet Hall', defaultRoof: 'red', patterns: [/หอประชุม|โถงใหญ่|วิหาร|\bhalls?\b|\bchapels?\b/i] },
  { type: 'cottage', defaultName: 'Cloud Cottage', defaultRoof: 'green', patterns: [/กระท่อม|\bcottages?\b/i] },
  { type: 'house', defaultName: 'Village House', defaultRoof: 'red', patterns: [/บ้านเรือน|บ้านพัก|บ้าน|\bhouses?\b|\bhomes?\b/i] },
  { type: 'barn', defaultName: 'Sky Barn', defaultRoof: 'brown', patterns: [/โรงนา|\bbarns?\b/i] },
  { type: 'stall', defaultName: 'Market Stall', defaultRoof: 'cream', patterns: [/แผงขายของ|ร้านค้า|ตลาด|\bstalls?\b|\bshops?\b|\bmarkets?\b/i] },
  { type: 'wall', defaultName: 'Castle Wall', defaultRoof: 'slate', patterns: [/กำแพงเมือง|กำแพงปราสาท|กำแพง|\bwalls?\b/i] },
]

interface DecorSpec {
  kind: DecorationKind
  thaiLabel: string
  defaultColor: string
  airborne?: boolean
  edgeSnap?: boolean
  lockedKey?: string
  patterns: RegExp[]
}

const DECOR_SPECS: DecorSpec[] = [
  { kind: 'sky_dragon', thaiLabel: 'มังกรฟ้า', defaultColor: 'purple', airborne: true, lockedKey: 'decor:sky_dragon', patterns: [/มังกร|\bdragons?\b/i] },
  { kind: 'sky_beacon', thaiLabel: 'ประภาคารลำแสง', defaultColor: 'gold', lockedKey: 'decor:sky_beacon', patterns: [/ประภาคารลำแสง|หอแสง|ลำแสง|\bbeacons?\b/i] },
  { kind: 'rune_ring', thaiLabel: 'วงแหวนรูน', defaultColor: 'gold', airborne: true, lockedKey: 'decor:rune_ring', patterns: [/วงแหวนรูน|วงแหวนเวท|\brune[_\s]?rings?\b/i] },
  { kind: 'floating_obelisk', thaiLabel: 'เสาหินรูน', defaultColor: 'cyan', lockedKey: 'decor:floating_obelisk', patterns: [/เสาหินรูน|เสาลอยฟ้า|\bobelisks?\b/i] },
  { kind: 'waterfall', thaiLabel: 'น้ำตก', defaultColor: 'cyan', edgeSnap: true, patterns: [/น้ำตก|\bwaterfalls?\b/i] },
  { kind: 'sakura_tree', thaiLabel: 'ต้นซากุระ', defaultColor: 'pink', patterns: [/ซากุระ|\bsakura\b|\bcherry\b/i] },
  { kind: 'glow_tree', thaiLabel: 'ต้นไม้เรืองแสง', defaultColor: 'cyan', patterns: [/ต้นไม้เรืองแสง|ต้นไม้เวท|\bglow[_\s]?trees?\b|\bmagic[_\s]?trees?\b/i] },
  { kind: 'pine_tree', thaiLabel: 'ต้นสน', defaultColor: 'green', patterns: [/ต้นสน|\bpines?\b|\bevergreens?\b/i] },
  { kind: 'crystal_cluster', thaiLabel: 'คริสตัล', defaultColor: 'cyan', patterns: [/คริสตัล|ผลึก|\bcrystals?\b/i] },
  { kind: 'flower_garden', thaiLabel: 'สวนดอกไม้', defaultColor: 'pink', patterns: [/สวนดอกไม้|ดอกไม้|\bflowers?\b|\bgardens?\b/i] },
  { kind: 'magic_fountain', thaiLabel: 'น้ำพุเวทมนตร์', defaultColor: 'cyan', patterns: [/น้ำพุ|\bfountains?\b/i] },
  { kind: 'airship', thaiLabel: 'เรือเหาะ', defaultColor: 'warm', airborne: true, patterns: [/เรือเหาะ|\bairships?\b|\bzeppelins?\b/i] },
  { kind: 'hot_air_balloon', thaiLabel: 'บอลลูน', defaultColor: 'pink', airborne: true, patterns: [/บอลลูน|\bballoons?\b/i] },
  { kind: 'fireflies', thaiLabel: 'หิ่งห้อย', defaultColor: 'gold', airborne: true, patterns: [/หิ่งห้อย|\bfirefl(?:y|ies)\b/i] },
  { kind: 'birds', thaiLabel: 'ฝูงนก', defaultColor: 'white', airborne: true, patterns: [/ฝูงนก|นกบิน|\bbirds?\b/i] },
  { kind: 'banner_pole', thaiLabel: 'ธงปราสาท', defaultColor: 'red', patterns: [/เสาธง|ธง|\bbanners?\b|\bflags?\b/i] },
  { kind: 'torch_brazier', thaiLabel: 'กระถางไฟ', defaultColor: 'warm', patterns: [/กระถางไฟ|คบเพลิง|\btorch(?:es)?\b|\bbraziers?\b/i] },
  { kind: 'arch_gate', thaiLabel: 'ซุ้มประตูโค้ง', defaultColor: 'warm', patterns: [/ซุ้มโค้ง|ซุ้มประตู|\barch(?:es)?\b/i] },
  { kind: 'statue', thaiLabel: 'รูปปั้น', defaultColor: 'cream', patterns: [/รูปปั้น|อนุสาวรีย์|\bstatues?\b/i] },
  { kind: 'bridge_arch', thaiLabel: 'สะพานโค้ง', defaultColor: 'brown', patterns: [/สะพานโค้ง|สะพานเล็ก|\bbridge[_\s]?arch(?:es)?\b/i] },
  { kind: 'willow_tree', thaiLabel: 'ต้นหลิวย้อย', defaultColor: 'green', patterns: [/ต้นหลิว|หลิวย้อย|\bwillows?\b/i] },
  { kind: 'autumn_tree', thaiLabel: 'ต้นเมเปิลทอง', defaultColor: 'orange', patterns: [/เมเปิล|ใบไม้ร่วง|\bmaples?\b|\bautumn[_\s]?trees?\b/i] },
  { kind: 'bamboo_grove', thaiLabel: 'กอไผ่เขียว', defaultColor: 'green', patterns: [/กอไผ่|ต้นไผ่|ป่าไผ่|\bbamboos?\b/i] },
  { kind: 'giant_mushroom', thaiLabel: 'เห็ดยักษ์เรืองแสง', defaultColor: 'purple', patterns: [/เห็ดยักษ์|เห็ดเรืองแสง|เห็ด|\bmushrooms?\b/i] },
  { kind: 'cherry_pond', thaiLabel: 'บ่อปลาคาร์ป', defaultColor: 'cyan', patterns: [/บ่อปลาคาร์ป|บ่อปลา|สระบัว|\bkoi\b|\bponds?\b/i] },
  { kind: 'hedge_maze', thaiLabel: 'พุ่มไม้ตัดแต่ง', defaultColor: 'pink', patterns: [/พุ่มไม้|เขาวงกต|\bhedges?\b|\btopiar(?:y|ies)\b/i] },
  { kind: 'rock_arch', thaiLabel: 'ซุ้มหินธรรมชาติ', defaultColor: 'cyan', patterns: [/ซุ้มหินธรรมชาติ|โขดหิน|\brock[_\s]?arch(?:es)?\b/i] },
  { kind: 'stone_path', thaiLabel: 'ทางเดินหิน', defaultColor: 'warm', patterns: [/ทางเดินหิน|ทางเดิน|ถนนหิน|\bpaths?\b|\bcobbles?\b|\bwalkways?\b/i] },
  { kind: 'well', thaiLabel: 'บ่อน้ำอธิษฐาน', defaultColor: 'cyan', patterns: [/บ่อน้ำอธิษฐาน|บ่อน้ำ|\bwishing[_\s]?wells?\b|\bwells?\b/i] },
  { kind: 'campfire', thaiLabel: 'กองไฟแคมป์', defaultColor: 'warm', patterns: [/กองไฟ|แคมป์ไฟ|\bcampfires?\b|\bbonfires?\b/i] },
  { kind: 'portal_gate', thaiLabel: 'ประตูมิติเวท', defaultColor: 'purple', patterns: [/ประตูมิติ|วาร์ป|\bportals?\b/i] },
  { kind: 'torii_gate', thaiLabel: 'ซุ้มโทริอิ', defaultColor: 'red', patterns: [/โทริอิ|เสาโทริอิ|\btoriis?\b/i] },
  { kind: 'clock_sundial', thaiLabel: 'นาฬิกาแดดดารา', defaultColor: 'gold', patterns: [/นาฬิกาแดด|\bsundials?\b/i] },
  { kind: 'cart_wagon', thaiLabel: 'เกวียนพ่อค้า', defaultColor: 'warm', patterns: [/เกวียน|รถม้า|\bwagons?\b|\bcarts?\b/i] },
  { kind: 'bench_lamp', thaiLabel: 'ม้านั่งสวน', defaultColor: 'warm', patterns: [/ม้านั่ง|\bbenches?\b/i] },
  { kind: 'butterflies', thaiLabel: 'ฝูงผีเสื้อเรืองแสง', defaultColor: 'pink', patterns: [/ผีเสื้อ|\bbutterfl(?:y|ies)\b/i] },
  { kind: 'sky_lanterns', thaiLabel: 'โคมลอยยี่เป็ง', defaultColor: 'warm', patterns: [/โคมลอย|ยี่เป็ง|\bsky[_\s]?lanterns?\b|\bfloating[_\s]?lanterns?\b/i] },
  { kind: 'cloud_manta', thaiLabel: 'กระเบนเมฆา', defaultColor: 'cyan', airborne: true, patterns: [/กระเบน|ปลากระเบน|\bmantas?\b/i] },
]

const WEATHER_PATTERNS: Array<{ preset: WeatherPreset; label: string; lockedKey?: string; regex: RegExp }> = [
  { preset: 'eclipse', label: 'สุริยุปราคา (Eclipse)', lockedKey: 'weather:eclipse', regex: [/สุริยุปราคา|\beclipse\b/i][0] },
  { preset: 'aurora', label: 'แสงเหนือ (Aurora)', regex: /ออโรร่า|แสงเหนือ|\baurora\b/i },
  { preset: 'storm', label: 'พายุฝนฟ้าคะนอง (Storm)', regex: /พายุ|ฝนตก|ฟ้าร้อง|\bstorm\b|\brain\b/i },
  { preset: 'snow', label: 'หิมะโปรย (Snow)', regex: /หิมะ|หน้าหนาว|\bsnow\b|\bwinter\b/i },
  { preset: 'sunset', label: 'ยามเย็น (Sunset)', regex: /พระอาทิตย์ตก|ยามเย็น|อัสดง|\bsunset\b|\bdusk\b/i },
  { preset: 'dawn', label: 'รุ่งอรุณ (Dawn)', regex: /รุ่งอรุณ|ยามเช้า|พระอาทิตย์ขึ้น|\bdawn\b|\bmorning\b|\bsunrise\b/i },
  { preset: 'moonlit', label: 'คืนจันทร์เพ็ญ (Moonlit)', regex: /กลางคืน|จันทร์เพ็ญ|พระจันทร์|\bmoonlit\b|\bnight\b/i },
]

const COLOR_PATTERNS: Array<{ id: string; roofId?: string; lockedRoofKey?: string; regex: RegExp }> = [
  { id: 'cyan', roofId: 'aurora_roof', lockedRoofKey: 'roof:aurora_roof', regex: /สีออโรร่า|ออโรร่าปริซึม|\baurora[_\s]?roof\b/i },
  { id: 'cyan', roofId: 'crystal', lockedRoofKey: 'roof:crystal', regex: /สีคริสตัล|หลังคาคริสตัล|\bcrystal(?!\s*clusters?)\b/i },
  { id: 'purple', roofId: 'purple', regex: /สีม่วง|ม่วง|\bpurple\b|\bviolet\b|\bamethyst\b/i },
  { id: 'gold', roofId: 'gold', regex: /สีทอง|ทองคำ|ทอง|\bgold\b|\bgolden\b/i },
  { id: 'pink', roofId: 'pink', regex: /สีชมพู|ชมพู|\bpink\b|\bmagenta\b/i },
  { id: 'blue', roofId: 'blue', regex: /สีน้ำเงิน|น้ำเงิน|\bblue\b|\broyal\b/i },
  { id: 'cyan', roofId: 'cyan', regex: /สีฟ้า|ฟ้าใส|ฟ้า|\bcyan\b|\bice\b|\bturquoise\b/i },
  { id: 'red', roofId: 'red', regex: /สีแดง|แดง|\bred\b|\bcrimson\b/i },
  { id: 'green', roofId: 'green', regex: /สีเขียว|เขียว|\bgreen\b|\bemerald\b/i },
  { id: 'warm', roofId: 'cream', regex: /สีครีม|สีขาว|สีอุ่น|อบอุ่น|\bcream\b|\bwhite\b|\bwarm\b/i },
  { id: 'orange', roofId: 'brown', regex: /สีน้ำตาล|สีส้ม|\bbrown\b|\borange\b/i },
  { id: 'white', roofId: 'slate', regex: /สีเทา|สีหิน|\bslate\b|\bgray\b|\bgrey\b/i },
]

const RESIDENT_NAMES = [
  ['Lyra', 'Astronomer'],
  ['Rowan', 'Lantern Keeper'],
  ['Sora', 'Sky Cartographer'],
  ['Narin', 'Cloud Baker'],
  ['Kael', 'Bell Ringer'],
  ['Mira', 'Alchemist'],
  ['Tavin', 'Airship Pilot'],
  ['Pim', 'Florist'],
] as const

const THAI_NUMBER_WORDS: Record<string, number> = {
  หนึ่ง: 1,
  สอง: 2,
  สาม: 3,
  สี่: 4,
  ห้า: 5,
  หก: 6,
  เจ็ด: 7,
  แปด: 8,
  เก้า: 9,
  สิบ: 10,
}

const EN_NUMBER_WORDS: Array<[RegExp, number]> = [
  [/\bone\b/i, 1],
  [/\btwo\b/i, 2],
  [/\bthree\b/i, 3],
  [/\bfour\b/i, 4],
  [/\bfive\b/i, 5],
  [/\bsix\b/i, 6],
  [/\bseven\b/i, 7],
  [/\beight\b/i, 8],
  [/\bnine\b/i, 9],
  [/\bten\b/i, 10],
]

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function extractCount(clause: string, fallback = 1, maxCount = 12): number {
  const numMatch = clause.match(/\b(\d{1,2})\b/)
  if (numMatch) {
    return Math.max(1, Math.min(maxCount, parseInt(numMatch[1], 10)))
  }
  const lower = clause.toLowerCase()
  for (const [word, val] of Object.entries(THAI_NUMBER_WORDS)) {
    if (lower.includes(word)) return Math.max(1, Math.min(maxCount, val))
  }
  for (const [re, val] of EN_NUMBER_WORDS) {
    if (re.test(clause)) return Math.max(1, Math.min(maxCount, val))
  }
  if (/ล้อมรอบ|รอบเกาะ|รอบปราสาท|\bring\b|\bcircle\b|\baround\b|\bcorners?\b/i.test(clause)) {
    return 4
  }
  if (/คู่|สองฝั่ง|\btwin\b|\bpair\b/i.test(clause)) {
    return 2
  }
  return fallback
}

function extractColor(clause: string, unlockedItems: readonly string[]): { light: string; roof: string; warning?: string } | null {
  for (const c of COLOR_PATTERNS) {
    if (c.regex.test(clause)) {
      if (c.lockedRoofKey && !isItemUnlocked(c.lockedRoofKey, unlockedItems)) {
        return {
          light: c.id,
          roof: c.id === 'cyan' ? 'cyan' : 'purple',
          warning: `หลังคา ${c.roofId} ยังไม่ปลดล็อกใน Stardust Shop จึงใช้สีพื้นฐานแทน`,
        }
      }
      return { light: c.id, roof: c.roofId ?? c.id }
    }
  }
  return null
}

type LayoutPattern = 'ring' | 'row' | 'corners' | 'edge' | 'air'

function computePositions(
  count: number,
  radius: number,
  pattern: LayoutPattern,
  seedOffset: number,
): Array<{ x: number; z: number; yOffset: number; rotY: number }> {
  const pts: Array<{ x: number; z: number; yOffset: number; rotY: number }> = []
  const safeR = Math.max(2.2, Math.min(9.5, radius))

  if (pattern === 'row') {
    const span = Math.min(safeR * 1.25, Math.max(2.6, (count - 1) * 1.9))
    const zRow = round2(safeR * 0.42)
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5
      pts.push({ x: round2(t * span), z: zRow, yOffset: 0, rotY: 0 })
    }
    return pts
  }

  if (pattern === 'corners') {
    const d = round2(safeR * 0.56)
    const corners = [
      [d, d],
      [-d, d],
      [-d, -d],
      [d, -d],
    ]
    for (let i = 0; i < count; i++) {
      const [cx, cz] = corners[i % corners.length]
      pts.push({ x: cx, z: cz, yOffset: 0, rotY: round2(Math.atan2(-cx, -cz)) })
    }
    return pts
  }

  const dist =
    pattern === 'edge'
      ? safeR * 0.88
      : pattern === 'air'
        ? safeR * 1.05
        : count === 1
          ? safeR * 0.48
          : safeR * 0.68

  for (let i = 0; i < count; i++) {
    const angle = seedOffset + (i / Math.max(1, count)) * Math.PI * 2
    const x = round2(Math.cos(angle) * dist)
    const z = round2(Math.sin(angle) * dist)
    const yOffset = pattern === 'air' ? round2(3.6 + (i % 3) * 1.1) : 0
    const rotY = round2(Math.atan2(-x, -z))
    pts.push({ x, z, yOffset, rotY })
  }
  return pts
}

/**
 * Tier 1: Deterministic Local Smart Thai/EN Spell Engine.
 * Works instantly offline/local with zero API cost and strict SQL allowlist validation.
 */
export function compileLocalSpell(
  rawPrompt: string,
  snapshot: WorldSnapshot,
  unlockedItems: readonly string[] = [],
): MagicSpellResult {
  const prompt = rawPrompt.trim()
  if (!prompt) {
    return {
      ok: false,
      sql: '',
      explanation: '',
      summary: '',
      tier: 'local',
      statementsCount: 0,
      error: 'กรุณาพิมพ์คำสั่งเวทมนตร์ (ภาษาไทยหรืออังกฤษ)',
    }
  }

  const mainIsland = snapshot.islands[0]
  if (!mainIsland) {
    return {
      ok: false,
      sql: '',
      explanation: '',
      summary: '',
      tier: 'local',
      statementsCount: 0,
      error: 'ไม่พบเกาะหลักในโลกปัจจุบัน กรุณาสร้างเกาะอย่างน้อย 1 เกาะก่อน',
    }
  }

  const islandId = Number.isInteger(Number(mainIsland.id)) ? Number(mainIsland.id) : 1
  const radius = Number.isFinite(Number(mainIsland.radius)) && Number(mainIsland.radius) > 0 ? Number(mainIsland.radius) : 6.2
  const clauses = prompt
    .split(/(?:\s*(?:และ|พร้อมกับ|พร้อม|แล้วก็|,|\+|\band\b|\bthen\b)\s*)/i)
    .map((c) => c.trim())
    .filter(Boolean)

  const sqlParts: string[] = [`-- ✦ Magic Wand Spell: ${prompt.replace(/[\r\n]+/g, ' ').slice(0, 80)}`]
  const explanations: string[] = []
  const warnings: string[] = []
  let seedOffset = ((snapshot.buildings.length + snapshot.decorations.length) % 8) * 0.42

  for (const clause of clauses) {
    let matchedClause = false
    const color = extractColor(clause, unlockedItems)

    // 1) Weather switch intent
    const isWeatherIntent =
      /อากาศ|โหมด|ท้องฟ้า|เปลี่ยนเป็น|เปิด|สภาพอากาศ|\bweather\b|\bsky\b|\bswitch\b|\bset\b|\bmake it\b/i.test(clause) ||
      WEATHER_PATTERNS.some((w) => clause.length <= 24 && w.regex.test(clause))
    if (isWeatherIntent) {
      for (const w of WEATHER_PATTERNS) {
        if (w.regex.test(clause)) {
          if (w.lockedKey && !isItemUnlocked(w.lockedKey, unlockedItems)) {
            warnings.push(`สภาพอากาศ ${w.label} ต้องปลดล็อกใน Stardust Shop ก่อน`)
          } else {
            sqlParts.push(`INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', ${sqlLiteral(w.preset)});`)
            explanations.push(`เปลี่ยนสภาพอากาศเป็น ${w.label}`)
            matchedClause = true
          }
          break
        }
      }
    }

    // 2) Mass delete / clear decorations or lanterns
    if (/ลบ|เคลียร์|ล้าง|\bclear\b|\bremove\b|\bdelete\b/i.test(clause)) {
      if (/ของตกแต่ง|ต้นไม้|ตกแต่ง|\bdecor/i.test(clause)) {
        sqlParts.push(`DELETE FROM decorations WHERE island_id = ${islandId};`)
        explanations.push('ล้างของตกแต่งบนเกาะหลัก')
        matchedClause = true
        continue
      }
      if (/ตะเกียง|โคม|\blantern/i.test(clause)) {
        sqlParts.push(`DELETE FROM lanterns WHERE island_id = ${islandId};`)
        explanations.push('ลบตะเกียงบนเกาะหลัก')
        matchedClause = true
        continue
      }
    }

    // 3) Mass update roof colors
    if (/เปลี่ยน|ทาสี|ปรับ|\bpaint\b|\brecolor\b|\bchange\b|\bturn\b/i.test(clause) && /หลังคา|\broof/i.test(clause)) {
      if (color?.warning) warnings.push(color.warning)
      const targetRoof = color?.roof ?? 'gold'
      const specificBuilding = BUILDING_SPECS.find((b) => b.patterns.some((p) => p.test(clause)))
      if (specificBuilding) {
        sqlParts.push(
          `UPDATE buildings SET roof_color = ${sqlLiteral(targetRoof)} WHERE type = ${sqlLiteral(specificBuilding.type)};`,
        )
        explanations.push(`เปลี่ยนสีหลังคา ${specificBuilding.type} เป็น ${targetRoof}`)
      } else {
        sqlParts.push(`UPDATE buildings SET roof_color = ${sqlLiteral(targetRoof)};`)
        explanations.push(`เปลี่ยนสีหลังคาอาคารทั้งหมดเป็น ${targetRoof}`)
      }
      matchedClause = true
      continue
    }

    // 4) Lantern lighting updates or additions (skip floating Yi Peng sky lanterns)
    if (
      /ตะเกียง|โคมไฟ|ไฟทั้งเกาะ|\blantern/i.test(clause) &&
      !/โคมลอย|ยี่เป็ง|\b(?:sky|floating)[_\s]?lantern/i.test(clause)
    ) {
      const isCreate = /สร้าง|เพิ่ม|วาง|ใส่|\badd\b|\bplace\b|\bspawn\b/i.test(clause)
      const bright = /สว่างสุด|สว่างมาก|จ้า|\bmax\b|\bbrightest\b|\bfull\b/i.test(clause) ? 1.0 : 0.85
      if (isCreate) {
        const count = extractCount(clause, 4, 10)
        const lColor = color?.light ?? 'warm'
        const pts = computePositions(count, radius, 'ring', seedOffset)
        seedOffset += 0.35
        for (const p of pts) {
          sqlParts.push(
            `INSERT INTO lanterns (island_id, brightness, active, color, x, z) VALUES (${islandId}, ${bright}, 1, ${sqlLiteral(lColor)}, ${p.x}, ${p.z});`,
          )
        }
        explanations.push(`วางตะเกียงสี ${lColor} จำนวน ${count} ดวงรอบเกาะ`)
        matchedClause = true
        continue
      } else {
        const sets: string[] = ['active = 1']
        if (/ปิดไฟ|ดับไฟ|\boff\b|\bdim\b/i.test(clause)) {
          sets[0] = 'active = 0'
        } else {
          sets.push(`brightness = ${bright}`)
          if (color) sets.push(`color = ${sqlLiteral(color.light)}`)
        }
        sqlParts.push(`UPDATE lanterns SET ${sets.join(', ')};`)
        explanations.push(
          sets[0] === 'active = 0'
            ? 'ปิดไฟตะเกียงทั้งหมด'
            : `ปรับตะเกียงทั้งหมด (${color ? `สี ${color.light}, ` : ''}ความสว่าง ${Math.round(bright * 100)}%)`,
        )
        matchedClause = true
        continue
      }
    }

    // 5) Add residents
    if (/ชาวเมือง|ผู้คน|พลเมือง|คนอยู่|\bresidents?\b|\bvillagers?\b|\bpeople\b/i.test(clause)) {
      const targetBuilding = snapshot.buildings[0]
      if (targetBuilding) {
        const count = extractCount(clause, 3, 8)
        for (let i = 0; i < count; i++) {
          const [rName, role] = RESIDENT_NAMES[(snapshot.residents.length + i) % RESIDENT_NAMES.length]
          const age = 22 + ((i * 7) % 35)
          const rawBId = Number(snapshot.buildings[i % snapshot.buildings.length].id)
          const bId = Number.isInteger(rawBId) ? rawBId : 1
          sqlParts.push(
            `INSERT INTO residents (building_id, name, occupation, age) VALUES (${bId}, ${sqlLiteral(rName)}, ${sqlLiteral(role)}, ${age});`,
          )
        }
        explanations.push(`เพิ่มชาวเมือง ${count} คนเข้าสู่ปราสาท`)
        matchedClause = true
        continue
      }
    }

    // 6) Spawn Buildings
    const bSpec = BUILDING_SPECS.find((b) => b.patterns.some((p) => p.test(clause)))
    if (bSpec) {
      const count = extractCount(clause, 1, 8)
      const pattern: LayoutPattern = /แถว|\brow\b|\bline\b/i.test(clause)
        ? 'row'
        : /มุม|\bcorners?\b/i.test(clause)
          ? 'corners'
          : 'ring'
      if (color?.warning) warnings.push(color.warning)
      const roof = color?.roof ?? bSpec.defaultRoof
      const pts = computePositions(count, radius, pattern, seedOffset)
      seedOffset += 0.55
      pts.forEach((p, idx) => {
        const label = count > 1 ? `${bSpec.defaultName} ${idx + 1}` : bSpec.defaultName
        sqlParts.push(
          `INSERT INTO buildings (island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (${islandId}, ${sqlLiteral(label)}, ${sqlLiteral(bSpec.type)}, ${sqlLiteral(roof)}, 1, ${p.x}, ${p.z}, ${p.rotY}, 1.0);`,
        )
      })
      explanations.push(`สร้าง ${bSpec.defaultName} (${bSpec.type}) หลังคา ${roof} จำนวน ${count} หลัง`)
      matchedClause = true
    }

    // 7) Spawn Decorations
    const dSpec = DECOR_SPECS.find((d) => d.patterns.some((p) => p.test(clause)))
    if (dSpec) {
      if (dSpec.lockedKey && !isItemUnlocked(dSpec.lockedKey, unlockedItems)) {
        warnings.push(`${dSpec.thaiLabel} เป็นไอเท็มพิเศษที่ต้องปลดล็อกใน Stardust Shop ก่อน`)
      } else {
        const count = extractCount(clause, dSpec.kind === 'sakura_tree' || dSpec.kind === 'pine_tree' ? 4 : 1, 10)
        const pattern: LayoutPattern = dSpec.airborne
          ? 'air'
          : dSpec.edgeSnap
            ? 'edge'
            : /แถว|\brow\b/i.test(clause)
              ? 'row'
              : 'ring'
        const dColor = color?.light ?? dSpec.defaultColor
        const pts = computePositions(count, radius, pattern, seedOffset)
        seedOffset += 0.48
        for (const p of pts) {
          sqlParts.push(
            `INSERT INTO decorations (island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (${islandId}, ${sqlLiteral(dSpec.kind)}, ${sqlLiteral(dColor)}, ${p.x}, ${p.z}, ${p.yOffset}, ${p.rotY}, 1.0);`,
          )
        }
        explanations.push(`วาง ${dSpec.thaiLabel} (${dSpec.kind}) จำนวน ${count} ชิ้น`)
        matchedClause = true
      }
    }

    // 8) Raise/lower island altitude
    if (/ยกเกาะ|เพิ่มความสูง|ลอยสูง|\baltitude\b|\braise\b/i.test(clause)) {
      const deltaMatch = clause.match(/(\d{2,3})/)
      const delta = deltaMatch ? Math.min(300, parseInt(deltaMatch[1], 10)) : 80
      sqlParts.push(`UPDATE islands SET altitude = MIN(1950, altitude + ${delta}) WHERE id = ${islandId};`)
      explanations.push(`ยกความสูงเกาะขึ้น +${delta}m`)
      matchedClause = true
    }

    if (!matchedClause && !warnings.length) {
      // ignore filler words silently if other clauses matched
    }
  }

  const sqlOnly = sqlParts.slice(1).join('\n')
  if (!sqlOnly.trim()) {
    return {
      ok: false,
      sql: '',
      explanation: '',
      summary: '',
      tier: 'local',
      statementsCount: 0,
      warning: warnings.join(' · ') || undefined,
      error:
        warnings[0] ??
        'ยังไม่เข้าใจคำสั่งนี้ ลองระบุสิ่งที่อยากสร้างหรือเปลี่ยน เช่น "สร้างหอคอยสีม่วง 4 ต้น", "ปลูกต้นซากุระ 5 ต้น", หรือ "เปิดโหมดออโรร่า"',
    }
  }

  const fullSql = sqlParts.join('\n')
  const safety = validateSafeWorldSql(fullSql, 25, { unlockedItems })
  if (!safety.ok) {
    return {
      ok: false,
      sql: fullSql,
      explanation: '',
      summary: '',
      tier: 'local',
      statementsCount: 0,
      error: safety.error,
    }
  }

  return {
    ok: true,
    sql: fullSql,
    explanation: explanations.join(' · '),
    summary: `Magic Wand: ${explanations[0] ?? prompt.slice(0, 42)}`,
    tier: 'local',
    statementsCount: safety.statements.length,
    warning: warnings.length ? warnings.join(' · ') : undefined,
  }
}

function isSafeEndpointUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:') return true
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true
    return false
  } catch {
    return false
  }
}

function getRemoteWandUrl(): string | null {
  const enableGemini = String(import.meta.env.VITE_ENABLE_GEMINI_WAND ?? '').toLowerCase() === 'true'
  if (!enableGemini) return null
  const custom = import.meta.env.VITE_MAGIC_WAND_URL?.trim()
  if (custom) {
    return isSafeEndpointUrl(custom) ? custom : null
  }
  const supaUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
  if (supaUrl && isSafeEndpointUrl(supaUrl)) {
    return `${supaUrl.replace(/\/+$/, '')}/functions/v1/magic-wand`
  }
  return null
}

export function isGeminiWandConfigured(): boolean {
  return Boolean(getRemoteWandUrl())
}

/**
 * Hybrid 2-Tier Magic Wand:
 * - If Gemini Edge Function proxy is enabled (`VITE_ENABLE_GEMINI_WAND=true`) and the player has a valid user
 *   access token, try Tier 2 first (with 6s timeout & strict client SQL + unlock safety check).
 * - Quota/rate-limit (429) responses surface a clear warning alongside local fallback or error if local cannot handle it.
 * - Otherwise (or on network/edge fallback), run Tier 1 Local Smart Thai/EN Spell Engine immediately.
 */
export async function castMagicWand(
  prompt: string,
  snapshot: WorldSnapshot,
  unlockedItems: readonly string[] = [],
  opts?: { accessToken?: string | null },
): Promise<MagicSpellResult> {
  const remoteUrl = getRemoteWandUrl()
  const accessToken = opts?.accessToken?.trim()
  let remoteNotice: string | undefined

  if (remoteUrl && accessToken && typeof fetch === 'function') {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      }
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
      if (anonKey) {
        headers.apikey = anonKey
      }
      const res = await fetch(remoteUrl, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          prompt,
          context: {
            weather: snapshot.meta.weather,
            mainIsland: snapshot.islands[0] ?? null,
            counts: {
              buildings: snapshot.buildings.length,
              decorations: snapshot.decorations.length,
              lanterns: snapshot.lanterns.length,
              residents: snapshot.residents.length,
            },
          },
        }),
      })
      clearTimeout(timer)
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean
          sql?: string
          explanation?: string
          summary?: string
        }
        if (data.ok && data.sql) {
          const check = validateSafeWorldSql(data.sql, 25, { unlockedItems })
          if (check.ok) {
            return {
              ok: true,
              sql: data.sql,
              explanation: data.explanation || 'ร่ายคาถาด้วย Gemini AI',
              summary: data.summary || `Magic Wand (AI): ${prompt.slice(0, 42)}`,
              tier: 'gemini',
              statementsCount: check.statements.length,
            }
          }
          remoteNotice = check.error
        }
      } else if (res.status === 429) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string }
        if (errData.error === 'ai_credits_exhausted') {
          remoteNotice = 'เครดิต Gemini AI หมดแล้ว (สลับใช้ Local Spell Engine แทน — เติมเครดิตได้ที่ร้านค้า)'
        } else if (errData.error === 'rate_limited_day') {
          remoteNotice = 'ใช้โควตา Gemini AI รายวันครบแล้ว (สลับใช้ Local Spell Engine แทน)'
        } else {
          remoteNotice = 'ส่งคำสั่ง AI เร็วเกินไป โปรดรอสักครู่ (สลับใช้ Local Spell Engine แทน)'
        }
      } else if (res.status === 422) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string }
        if (errData.error) remoteNotice = errData.error
      }
    } catch {
      clearTimeout(timer)
      // Gracefully fall back to Tier 1 Local Spell Engine
    }
  }

  const localRes = compileLocalSpell(prompt, snapshot, unlockedItems)
  if (remoteNotice) {
    if (localRes.ok) {
      return {
        ...localRes,
        warning: localRes.warning ? `${remoteNotice} · ${localRes.warning}` : remoteNotice,
      }
    }
    return {
      ...localRes,
      error: remoteNotice,
    }
  }
  return localRes
}
