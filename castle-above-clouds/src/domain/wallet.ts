import type {
  GuestLanternTier,
  SeasonInfo,
  TopUpPackage,
  UtilityPack,
} from '../sql/types'

export const TOPUP_PACKAGES: TopUpPackage[] = [
  {
    id: 'gems_starter_39',
    label: 'Starlight Pouch',
    thaiLabel: 'ถุงอัญมณีเริ่มต้น',
    priceThb: 39,
    priceThbSatang: 3900,
    gemsAmount: 45,
    bonusGems: 0,
    firstTopUpBonusGems: 15,
  },
  {
    id: 'gems_popular_99',
    label: 'Astral Chest',
    thaiLabel: 'หีบดารายอดนิยม',
    priceThb: 99,
    priceThbSatang: 9900,
    gemsAmount: 120,
    bonusGems: 10,
    firstTopUpBonusGems: 30,
    badge: 'POPULAR',
  },
  {
    id: 'gems_royal_199',
    label: 'Crown Vault',
    thaiLabel: 'คลังมงกุฎฟ้า',
    priceThb: 199,
    priceThbSatang: 19900,
    gemsAmount: 260,
    bonusGems: 30,
    firstTopUpBonusGems: 60,
  },
  {
    id: 'gems_sovereign_499',
    label: 'Celestial Treasury',
    thaiLabel: 'มหาสมบัติแห่งเมฆา',
    priceThb: 499,
    priceThbSatang: 49900,
    gemsAmount: 700,
    bonusGems: 100,
    firstTopUpBonusGems: 150,
    badge: 'BEST VALUE',
  },
]

export const UTILITY_PACKS: UtilityPack[] = [
  {
    key: 'ai_credits_25',
    label: '25 AI Spell Credits',
    thaiLabel: 'เครดิตคทา AI 25 ครั้ง',
    description: 'ใช้เสกปราสาทด้วย Gemini AI เพิ่มเติมหลังโควตาฟรีรายวัน (5 ครั้ง/วัน)',
    costGems: 25,
    grantsAiCredits: 25,
  },
  {
    key: 'ai_credits_100',
    label: '100 AI Spell Credits',
    thaiLabel: 'เครดิตคทา AI 100 ครั้ง',
    description: 'แพ็กสุดคุ้มสำหรับนักสร้างที่ชอบสั่ง AI ออกแบบเกาะและคาถา SQL ซับซ้อน',
    costGems: 80,
    grantsAiCredits: 100,
  },
  {
    key: 'world_slot_1',
    label: '+1 Cloud Island Slot',
    thaiLabel: '+1 สล็อตบันทึกเกาะบนคลาวด์',
    description: 'ขยายจำนวนเกาะที่เผยแพร่พร้อมกันได้เพิ่มอีก 1 เกาะ (สูงสุด 20 เกาะ)',
    costGems: 60,
    grantsWorldSlots: 1,
  },
  {
    key: 'world_slot_3',
    label: '+3 Cloud Island Slots',
    thaiLabel: '+3 สล็อตบันทึกเกาะบนคลาวด์',
    description: 'เหมาะสำหรับสายสะสมหลายธีม ทำเกาะของขวัญ และส่งเข้าประกวดหลายแบบ',
    costGems: 150,
    grantsWorldSlots: 3,
  },
]

export interface PaidLanternSpec {
  tier: GuestLanternTier
  label: string
  thaiLabel: string
  costGems: number
  creatorStardustReward: number
  description: string
  accentHex: string
}

export const PAID_LANTERN_TIERS: PaidLanternSpec[] = [
  {
    tier: 'standard',
    label: 'Classic Paper Lantern',
    thaiLabel: 'โคมกระดาษคลาสสิก (ฟรี)',
    costGems: 0,
    creatorStardustReward: 0,
    description: 'โคมอวยพรลอยวนรอบเกาะพร้อมข้อความของคุณ',
    accentHex: '#ffb46a',
  },
  {
    tier: 'golden',
    label: 'Golden Wish Lantern',
    thaiLabel: 'โคมทองคำอวยพร',
    costGems: 15,
    creatorStardustReward: 35,
    description: 'โคมทองเรืองแสงโดดเด่นพร้อมวงแหวนประกาย + ส่ง +35 ผงดาวให้เจ้าของเกาะ',
    accentHex: '#ffd966',
  },
  {
    tier: 'fireworks',
    label: 'Starburst Fireworks Lantern',
    thaiLabel: 'โคมดอกไม้ไฟดารา',
    costGems: 35,
    creatorStardustReward: 85,
    description: 'โคมพลุดาวแตกประกายกลางฟ้า + ส่ง +85 ผงดาวเป็นกำลังใจให้เจ้าของเกาะ',
    accentHex: '#ff7be5',
  },
  {
    tier: 'dragon',
    label: 'Celestial Dragon Lantern',
    thaiLabel: 'โคมมังกรจักรพรรดิ',
    costGems: 70,
    creatorStardustReward: 180,
    description: 'โคมมังกรขนาดใหญ่ลอยสง่าเหนือปราสาท + ส่ง +180 ผงดาวให้เจ้าของเกาะ',
    accentHex: '#9d7bff',
  },
]

export const ACTIVE_SEASON_DEFAULT: SeasonInfo = {
  id: 'season_1_aurora',
  slug: 'season-1-celestial-architects',
  title: 'Season 1: Celestial Architects',
  thai_title: 'ซีซัน 1 · มหาสถาปนิกแห่งทะเลเมฆ',
  pass_cost_gems: 120,
  starts_at: '2026-12-01T00:00:00Z',
  ends_at: '2027-01-31T23:59:59Z',
  is_active: true,
  tiers: [
    {
      level: 1,
      xpRequired: 100,
      freeRewardLabel: '+60 Stardust',
      freeRewardStardust: 60,
      premiumRewardLabel: '+15 AI Spell Credits',
      premiumRewardAiCredits: 15,
    },
    {
      level: 2,
      xpRequired: 250,
      freeRewardLabel: '+80 Stardust',
      freeRewardStardust: 80,
      premiumRewardLabel: 'Crystal Biome (เกาะคริสตัล)',
      premiumRewardItemKey: 'biome:crystal',
    },
    {
      level: 3,
      xpRequired: 450,
      freeRewardLabel: '+120 Stardust',
      freeRewardStardust: 120,
      premiumRewardLabel: 'Starlight Orrery 3D',
      premiumRewardItemKey: 'decor:star_orrery',
    },
    {
      level: 4,
      xpRequired: 700,
      freeRewardLabel: '+160 Stardust',
      freeRewardStardust: 160,
      premiumRewardLabel: '+35 AI Spell Credits',
      premiumRewardAiCredits: 35,
    },
    {
      level: 5,
      xpRequired: 1000,
      freeRewardLabel: '+250 Stardust',
      freeRewardStardust: 250,
      premiumRewardLabel: 'Sky Phoenix 3D (ฟีนิกซ์เพลิง)',
      premiumRewardItemKey: 'decor:sky_phoenix',
    },
  ],
}

export function computePackageGems(pkg: TopUpPackage, isFirstTopUp: boolean): number {
  const base = Number.isFinite(pkg.gemsAmount) ? pkg.gemsAmount : 0
  const bonus = Number.isFinite(pkg.bonusGems) ? pkg.bonusGems : 0
  const first = isFirstTopUp && Number.isFinite(pkg.firstTopUpBonusGems) ? pkg.firstTopUpBonusGems : 0
  return Math.max(0, Math.round(base + bonus + first))
}

export function computeBlueprintRevenueSplit(priceGems: number): { creatorShare: number; platformFee: number } {
  const safe = Number.isFinite(priceGems) ? priceGems : 0
  const clean = Math.max(0, Math.round(safe))
  const creatorShare = Math.floor(clean * 0.7)
  return { creatorShare, platformFee: clean - creatorShare }
}

export function getPaidLanternSpec(tier: GuestLanternTier | undefined): PaidLanternSpec {
  return PAID_LANTERN_TIERS.find((t) => t.tier === tier) ?? PAID_LANTERN_TIERS[0]
}
