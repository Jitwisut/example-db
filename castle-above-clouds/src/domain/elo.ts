import type { ChallengeBudget, PublishedWorld, SkyNode, WeatherPreset } from '../sql/types'

export interface EloUpdate {
  winnerAfter: number
  loserAfter: number
  delta: number
}

/** Standard chess-style Elo rating update (K = 32, minimum +4 delta so votes always feel impactful) */
export function computeEloUpdate(winnerElo: number, loserElo: number, k = 32): EloUpdate {
  const expectedWin = 1 / (1 + Math.pow(10, (loserElo - winnerElo) / 400))
  const delta = Math.max(4, Math.round(k * (1 - expectedWin)))
  return {
    winnerAfter: winnerElo + delta,
    loserAfter: Math.max(800, loserElo - delta),
    delta,
  }
}

/** Map Elo rating directly to physical floating sky altitude (meters) */
export function eloToSkyAltitude(elo: number): number {
  return Math.max(1160, Math.min(1380, Math.round(1180 + (elo - 1100) * 0.45)))
}

/**
 * Deterministic 3D layout for the Shared Sky Archipelago:
 * - Ranks 1..10 form the majestic "Crown Ring" elevated near the moon (y = +16..+24)
 * - Ranks 11..30 spread below along a golden-angle spiral descending into the cloud sea
 */
export function layoutSharedSky(worlds: PublishedWorld[], maxNodes = 30): SkyNode[] {
  const sorted = [...worlds]
    .sort((a, b) => (b.elo_rating ?? 1200) - (a.elo_rating ?? 1200) || b.visit_count - a.visit_count)
    .slice(0, maxNodes)

  const goldenAngle = 2.39996323
  const nodes: SkyNode[] = []

  sorted.forEach((world, idx) => {
    const rank = idx + 1
    const elo = world.elo_rating ?? 1200
    const skyAltitude = eloToSkyAltitude(elo)

    if (rank <= 10) {
      // Crown Ring: #1 sits highest at front-center-top; #2..#10 form an elevated halo ring
      const t = (rank - 1) / 10
      const angle = -Math.PI / 2 + t * Math.PI * 2
      const ringR = rank === 1 ? 0 : 34 + (rank % 2) * 7
      const skyX = rank === 1 ? 0 : +(Math.cos(angle) * ringR).toFixed(2)
      const skyZ = rank === 1 ? -6 : +(Math.sin(angle) * ringR).toFixed(2)
      const skyY = +(23 - (rank - 1) * 0.85).toFixed(2)
      nodes.push({ world, rank, elo, skyAltitude, tier: 'crown', skyX, skyY, skyZ })
    } else {
      const k = rank - 10
      const angle = k * goldenAngle
      const radius = 26 + Math.sqrt(k) * 14.5
      const skyX = +(Math.cos(angle) * radius).toFixed(2)
      const skyZ = +(Math.sin(angle) * radius).toFixed(2)
      const tier = rank <= 20 ? 'upper' : 'cloud'
      const skyY = +(10 - (k - 1) * 0.85).toFixed(2)
      nodes.push({ world, rank, elo, skyAltitude, tier, skyX, skyY, skyZ })
    }
  })

  return nodes
}

/** Curated weekly auto-rotation theme presets for Admin quick-fill or scheduled rotation */
export interface SeasonThemePreset {
  slugPrefix: string
  title: string
  thai_title: string
  theme_prompt: string
  recommended_weather: WeatherPreset
  budget: ChallengeBudget
}

export const SEASON_THEMES: SeasonThemePreset[] = [
  {
    slugPrefix: 'aurora-citadel',
    title: 'Aurora Crystal Citadel',
    thai_title: 'ปราสาทคริสตัลใต้แสงเหนือ',
    theme_prompt: 'สร้างปราสาทลอยฟ้าใต้แสงเหนือที่ผสานหอดูดาว คริสตัล และแสงตะเกียงโทนฟ้า-ม่วงให้งดงามที่สุด',
    recommended_weather: 'aurora',
    budget: { maxIslands: 3, maxBuildings: 15, maxDecorations: 25, maxLanterns: 15 },
  },
  {
    slugPrefix: 'storm-fortress',
    title: 'Stormwatch Fortress',
    thai_title: 'ป้อมปราการฝ่าพายุฟ้าแลบ',
    theme_prompt: 'ออกแบบป้อมปราการหิน กำแพง หอคอย และกระถางคบเพลิงที่ยืนหยัดอย่างสง่างามท่ามกลางพายุฝน',
    recommended_weather: 'storm',
    budget: { maxIslands: 3, maxBuildings: 16, maxDecorations: 22, maxLanterns: 16 },
  },
  {
    slugPrefix: 'sakura-dawn',
    title: 'Sakura Dawn Sanctuary',
    thai_title: 'วิหารซากุระยามรุ่งสาง',
    theme_prompt: 'สร้างเกาะสวนซากุระ น้ำตก บ่อน้ำ และสะพานโค้งในแสงสีทองยามเช้าให้ผ่อนคลายและชวนฝันที่สุด',
    recommended_weather: 'dawn',
    budget: { maxIslands: 2, maxBuildings: 12, maxDecorations: 30, maxLanterns: 14 },
  },
  {
    slugPrefix: 'eclipse-sanctum',
    title: 'Eclipse Sanctum',
    thai_title: 'วิหารสุริยุปราคาเหนือเมฆ',
    theme_prompt: 'ออกแบบอาณาจักรลึกลับใต้สุริยุปราคา ประดับแสงไฟสีทอง-แดงและของแต่งแฟนซีระดับตำนาน',
    recommended_weather: 'eclipse',
    budget: { maxIslands: 3, maxBuildings: 15, maxDecorations: 28, maxLanterns: 18 },
  },
]
