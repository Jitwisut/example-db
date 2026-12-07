import { ECONOMY, canPurchaseCosmetic } from '../domain/cosmetics'
import { computeEloUpdate, eloToSkyAltitude } from '../domain/elo'
import {
  ACTIVE_SEASON_DEFAULT,
  TOPUP_PACKAGES,
  UTILITY_PACKS,
  computeBlueprintRevenueSplit,
  computePackageGems,
  getPaidLanternSpec,
} from '../domain/wallet'
import type {
  ActionLogRow,
  BlueprintItem,
  Challenge,
  ChallengeEntry,
  ChallengeStatus,
  ContentReport,
  ContentReportStatus,
  ContentReportTarget,
  DuelMatchup,
  DuelVoteResult,
  GuestLantern,
  Profile,
  PublishedWorld,
  SeasonInfo,
  SeasonProgress,
  SkyBridge,
  SkyBridgeType,
  SkyGuild,
  SkyGuildMember,
  TopUpOrder,
  TopUpPackage,
  WalletCurrency,
  WalletLedgerEntry,
  WeatherPreset,
  WorldSnapshot,
  WorldTrophy,
} from '../sql/types'
import { computeWorldStats, validateChallengeEntry, validateSnapshot } from '../sql/validator'
import {
  type AuthSession,
  type CloudRepository,
  type CreateChallengeInput,
  type CreateSkyGuildInput,
  type DraftBundle,
  type PublishBlueprintInput,
  type ReleaseLanternInput,
  type SaveWorldInput,
  sanitizeSlug,
  sanitizeUsername,
  validateLanternInput,
} from './repository'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const KEYS = {
  session: 'cac_local_session_v2',
  users: 'cac_local_users_v2',
  worlds: 'cac_local_worlds_v2',
  lanterns: 'cac_local_guest_lanterns_v2',
  challenges: 'cac_local_challenges_v2',
  entries: 'cac_local_entries_v2',
  votes: 'cac_local_votes_v2',
  bridges: 'cac_local_bridges_v3',
  guilds: 'cac_local_guilds_v3',
  draft: 'cac_local_draft_v1',
  reports: 'cac_local_reports_v1',
  orders: 'cac_local_orders_v1',
  ledger: 'cac_local_ledger_v1',
  redeems: 'cac_local_redeems_v1',
  trophies: 'cac_local_trophies_v1',
  seasonProgress: 'cac_local_season_progress_v1',
  blueprints: 'cac_local_blueprints_v1',
  blueprintBuys: 'cac_local_blueprint_buys_v1',
}

interface StoredUser {
  id: string
  email: string
  password: string
  profile: Profile
}

interface StoredEntry {
  id: string
  challenge_id: string
  world_id: string
  owner_id: string
  elo_rating: number
  wins: number
  losses: number
  matches: number
  submitted_at: string
  submitted_snapshot?: WorldSnapshot
  submitted_weather?: WeatherPreset
  submitted_stats?: PublishedWorld['stats']
}

interface StoredVote {
  id: string
  challenge_id: string
  voter_id: string
  winner_entry_id: string
  loser_entry_id: string
  stardust_awarded: number
  day: string
  created_at: string
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`
}

function hashFnvLocalPassword(salt: string, password: string): string {
  const input = `${salt}:${password}`
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b)
  }
  return `fnv:${salt}:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

async function hashSha256LocalPassword(salt: string, password: string): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null
  const input = `${salt}:${password}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  return `sha256:${salt}:${hex}`
}

async function hashLocalPassword(salt: string, password: string): Promise<string> {
  const sha = await hashSha256LocalPassword(salt, password)
  if (sha) return sha
  return hashFnvLocalPassword(salt, password)
}

async function verifyLocalPassword(stored: string, candidate: string): Promise<{ ok: boolean; needsUpgrade: boolean }> {
  if (!stored || !candidate) return { ok: false, needsUpgrade: false }
  if (stored.startsWith('sha256:')) {
    const parts = stored.split(':')
    if (parts.length !== 3) return { ok: false, needsUpgrade: false }
    const computed = await hashSha256LocalPassword(parts[1], candidate)
    return { ok: computed === stored, needsUpgrade: false }
  }
  if (stored.startsWith('fnv:')) {
    const parts = stored.split(':')
    if (parts.length !== 3) return { ok: false, needsUpgrade: false }
    const ok = hashFnvLocalPassword(parts[1], candidate) === stored
    const canUpgrade = ok && typeof crypto !== 'undefined' && Boolean(crypto.subtle)
    return { ok, needsUpgrade: canUpgrade }
  }
  // Legacy plaintext migration support for existing localStorage entries (non-empty passwords only)
  const ok = stored === candidate
  return { ok, needsUpgrade: ok }
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10)
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v)
    },
    removeItem: (k) => {
      map.delete(k)
    },
  }
}

interface SeedCastleBlueprint {
  slug: string
  title: string
  username: string
  displayName: string
  weather: WeatherPreset
  elo: number
  visits: number
  roofA: string
  roofB: string
  lampColor: string
  seed: number
  decor: { kind: string; color: string }[]
  crownRank?: number | null
}

const SEED_BLUEPRINTS: SeedCastleBlueprint[] = [
  {
    slug: 'aurora-citadel',
    title: 'Aurora Spire Citadel',
    username: 'aria_sky',
    displayName: 'Aria Frost',
    weather: 'aurora',
    elo: 1472,
    visits: 312,
    roofA: 'crystal',
    roofB: 'purple',
    lampColor: 'cyan',
    seed: 412,
    crownRank: 1,
    decor: [
      { kind: 'waterfall', color: 'cyan' },
      { kind: 'crystal_cluster', color: 'cyan' },
      { kind: 'sky_beacon', color: 'cyan' },
      { kind: 'rune_ring', color: 'gold' },
      { kind: 'sky_dragon', color: 'purple' },
    ],
  },
  {
    slug: 'sakura-sanctuary',
    title: 'Sakura Dawn Sanctuary',
    username: 'kaito_cloud',
    displayName: 'Kaito Hana',
    weather: 'dawn',
    elo: 1435,
    visits: 268,
    roofA: 'pink',
    roofB: 'gold',
    lampColor: 'pink',
    seed: 777,
    crownRank: 2,
    decor: [
      { kind: 'sakura_tree', color: 'pink' },
      { kind: 'waterfall', color: 'cyan' },
      { kind: 'flower_garden', color: 'pink' },
      { kind: 'hot_air_balloon', color: 'gold' },
    ],
  },
  {
    slug: 'eclipse-monolith',
    title: 'Eclipse Obsidian Keep',
    username: 'nox_warden',
    displayName: 'Nox Eclipse',
    weather: 'eclipse',
    elo: 1408,
    visits: 224,
    roofA: 'gold',
    roofB: 'red',
    lampColor: 'orange',
    seed: 901,
    crownRank: 3,
    decor: [
      { kind: 'floating_obelisk', color: 'gold' },
      { kind: 'torch_brazier', color: 'red' },
      { kind: 'sky_beacon', color: 'gold' },
      { kind: 'airship', color: 'red' },
    ],
  },
  {
    slug: 'stormwatch-bastion',
    title: 'Stormwatch Bastion',
    username: 'thorin_gale',
    displayName: 'Thorin Gale',
    weather: 'storm',
    elo: 1370,
    visits: 185,
    roofA: 'slate',
    roofB: 'blue',
    lampColor: 'gold',
    seed: 223,
    decor: [
      { kind: 'torch_brazier', color: 'warm' },
      { kind: 'banner_pole', color: 'red' },
      { kind: 'statue', color: 'gold' },
    ],
  },
  {
    slug: 'starlight-observatory',
    title: 'Starlight Observatory',
    username: 'lyra_lens',
    displayName: 'Lyra Star',
    weather: 'moonlit',
    elo: 1344,
    visits: 162,
    roofA: 'blue',
    roofB: 'aurora_roof',
    lampColor: 'purple',
    seed: 334,
    decor: [
      { kind: 'glow_tree', color: 'cyan' },
      { kind: 'magic_fountain', color: 'purple' },
      { kind: 'fireflies', color: 'cyan' },
    ],
  },
  {
    slug: 'frostpeak-manor',
    title: 'Frostpeak Winter Manor',
    username: 'elsa_pine',
    displayName: 'Mina Frost',
    weather: 'snow',
    elo: 1318,
    visits: 147,
    roofA: 'crystal',
    roofB: 'slate',
    lampColor: 'white',
    seed: 512,
    decor: [
      { kind: 'pine_tree', color: 'green' },
      { kind: 'crystal_cluster', color: 'cyan' },
      { kind: 'arch_gate', color: 'cyan' },
    ],
  },
  {
    slug: 'golden-windmill-ridge',
    title: 'Golden Windmill Ridge',
    username: 'hugo_mill',
    displayName: 'Hugo Crane',
    weather: 'sunset',
    elo: 1295,
    visits: 133,
    roofA: 'cream',
    roofB: 'green',
    lampColor: 'warm',
    seed: 615,
    decor: [
      { kind: 'flower_garden', color: 'gold' },
      { kind: 'bridge_arch', color: 'warm' },
      { kind: 'birds', color: 'white' },
    ],
  },
  {
    slug: 'lantern-harbor',
    title: 'Sky Lantern Harbor',
    username: 'ploi_glow',
    displayName: 'Ploy Glow',
    weather: 'moonlit',
    elo: 1276,
    visits: 118,
    roofA: 'red',
    roofB: 'gold',
    lampColor: 'warm',
    seed: 708,
    decor: [
      { kind: 'airship', color: 'gold' },
      { kind: 'hot_air_balloon', color: 'red' },
      { kind: 'waterfall', color: 'cyan' },
    ],
  },
  {
    slug: 'amethyst-grove',
    title: 'Amethyst Crystal Grove',
    username: 'namo_rune',
    displayName: 'Namo Rune',
    weather: 'aurora',
    elo: 1258,
    visits: 109,
    roofA: 'purple',
    roofB: 'pink',
    lampColor: 'purple',
    seed: 819,
    decor: [
      { kind: 'crystal_cluster', color: 'purple' },
      { kind: 'glow_tree', color: 'pink' },
      { kind: 'magic_fountain', color: 'pink' },
    ],
  },
  {
    slug: 'emerald-arch-keep',
    title: 'Emerald Arch Keep',
    username: 'wren_leaf',
    displayName: 'Wren Leaf',
    weather: 'dawn',
    elo: 1240,
    visits: 96,
    roofA: 'green',
    roofB: 'cream',
    lampColor: 'green',
    seed: 912,
    decor: [
      { kind: 'arch_gate', color: 'warm' },
      { kind: 'flower_garden', color: 'green' },
      { kind: 'waterfall', color: 'cyan' },
    ],
  },
  {
    slug: 'sunset-belltower',
    title: 'Sunset Belltower Isle',
    username: 'tomas_bell',
    displayName: 'Tomas Bell',
    weather: 'sunset',
    elo: 1218,
    visits: 84,
    roofA: 'red',
    roofB: 'brown',
    lampColor: 'orange',
    seed: 145,
    decor: [
      { kind: 'banner_pole', color: 'gold' },
      { kind: 'torch_brazier', color: 'orange' },
    ],
  },
  {
    slug: 'misty-pine-outpost',
    title: 'Misty Pine Outpost',
    username: 'bram_watch',
    displayName: 'Bram Watch',
    weather: 'snow',
    elo: 1196,
    visits: 72,
    roofA: 'slate',
    roofB: 'brown',
    lampColor: 'warm',
    seed: 256,
    decor: [
      { kind: 'pine_tree', color: 'green' },
      { kind: 'bridge_arch', color: 'warm' },
    ],
  },
  {
    slug: 'cloud-market-square',
    title: 'Cloud Market Square',
    username: 'petra_bake',
    displayName: 'Petra Bloom',
    weather: 'dawn',
    elo: 1180,
    visits: 65,
    roofA: 'cream',
    roofB: 'red',
    lampColor: 'gold',
    seed: 367,
    decor: [
      { kind: 'hot_air_balloon', color: 'pink' },
      { kind: 'fireflies', color: 'warm' },
    ],
  },
  {
    slug: 'thunder-spire-watch',
    title: 'Thunder Spire Watch',
    username: 'vex_storm',
    displayName: 'Vex Storm',
    weather: 'storm',
    elo: 1164,
    visits: 58,
    roofA: 'blue',
    roofB: 'slate',
    lampColor: 'cyan',
    seed: 478,
    decor: [
      { kind: 'statue', color: 'cyan' },
      { kind: 'torch_brazier', color: 'blue' },
    ],
  },
  {
    slug: 'moonbeam-cottage',
    title: 'Moonbeam Cottage',
    username: 'sefa_moon',
    displayName: 'Sefa Lune',
    weather: 'moonlit',
    elo: 1148,
    visits: 49,
    roofA: 'slate',
    roofB: 'green',
    lampColor: 'warm',
    seed: 589,
    decor: [
      { kind: 'sakura_tree', color: 'pink' },
      { kind: 'fireflies', color: 'warm' },
    ],
  },
  {
    slug: 'driftwood-haven',
    title: 'Driftwood Sky Haven',
    username: 'lio_drift',
    displayName: 'Lio Fenn',
    weather: 'sunset',
    elo: 1130,
    visits: 41,
    roofA: 'brown',
    roofB: 'cream',
    lampColor: 'warm',
    seed: 690,
    decor: [
      { kind: 'birds', color: 'white' },
      { kind: 'pine_tree', color: 'green' },
    ],
  },
]

function buildSeedSnapshot(bp: SeedCastleBlueprint): WorldSnapshot {
  const altitude = eloToSkyAltitude(bp.elo)
  return {
    meta: {
      title: bp.title,
      weather: bp.weather,
      template: 'starter_keep',
      description: `อาณาจักรลอยฟ้าของ @${bp.username}`,
    },
    islands: [
      { id: 1, name: bp.title, altitude, district: 'Citadel', radius: 9.0, x: 0, z: 0, seed: bp.seed },
    ],
    buildings: [
      { id: 1, island_id: 1, name: 'Great Keep', type: 'keep', roof_color: bp.roofA, occupied: 1, x: 0, z: -1.5, rot_y: 0, scale: 1.0 },
      { id: 2, island_id: 1, name: 'Observatory', type: 'observatory', roof_color: bp.roofB, occupied: 1, x: 3.9, z: -1.3, rot_y: -0.4, scale: 1.0 },
      { id: 3, island_id: 1, name: 'Spire Tower', type: 'tower', roof_color: bp.roofA, occupied: 1, x: -3.8, z: -1.8, rot_y: 0.4, scale: 0.95 },
      { id: 4, island_id: 1, name: 'Gatehouse', type: 'gatehouse', roof_color: bp.roofB, occupied: 1, x: 0, z: 4.5, rot_y: 0, scale: 0.95 },
      { id: 5, island_id: 1, name: 'Sky Mill', type: 'windmill', roof_color: bp.roofB, occupied: 1, x: -3.6, z: 2.5, rot_y: 0.6, scale: 0.9 },
    ],
    decorations: bp.decor.map((d, i) => ({
      id: i + 1,
      island_id: 1,
      kind: d.kind,
      color: d.color,
      x: d.kind === 'waterfall' ? 6.6 : d.kind === 'airship' || d.kind === 'sky_dragon' || d.kind === 'hot_air_balloon' || d.kind === 'birds' || d.kind === 'rune_ring' ? 0 : Math.cos(i * 1.65) * 4.8,
      z: d.kind === 'waterfall' ? 4.4 : d.kind === 'airship' || d.kind === 'sky_dragon' || d.kind === 'hot_air_balloon' || d.kind === 'birds' || d.kind === 'rune_ring' ? 0 : Math.sin(i * 1.65) * 4.5,
      y_offset: d.kind === 'sky_dragon' ? 11 : d.kind === 'airship' || d.kind === 'hot_air_balloon' ? 9 : d.kind === 'birds' ? 12 : 0,
      rot_y: d.kind === 'waterfall' ? 0.85 : i * 0.5,
      scale: 1.0,
    })),
    residents: [
      { id: 1, building_id: 1, name: bp.displayName, occupation: 'architect', age: 29 },
      { id: 2, building_id: 2, name: 'Sefa Star', occupation: 'astronomer', age: 31 },
    ],
    lanterns: [
      { id: 1, building_id: 1, island_id: null, brightness: 0.95, active: 1, color: bp.lampColor, x: null, z: null },
      { id: 2, building_id: 2, island_id: null, brightness: 0.88, active: 1, color: bp.lampColor, x: null, z: null },
      { id: 3, building_id: 4, island_id: null, brightness: 0.9, active: 1, color: 'warm', x: null, z: null },
    ],
    routes: [],
  }
}

function createInitialSeedData() {
  const now = new Date()
  const nowIso = now.toISOString()
  const endsIso = new Date(now.getTime() + 5 * 24 * 3600 * 1000).toISOString()
  const pastStart = new Date(now.getTime() - 14 * 24 * 3600 * 1000).toISOString()
  const pastEnd = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString()

  const worlds: PublishedWorld[] = SEED_BLUEPRINTS.map((bp, idx) => {
    const snap = buildSeedSnapshot(bp)
    return {
      id: `seed_world_${idx + 1}`,
      owner_id: `seed_user_${idx + 1}`,
      owner_username: bp.username,
      owner_display_name: bp.displayName,
      slug: bp.slug,
      title: bp.title,
      weather: bp.weather,
      snapshot: snap,
      action_log: [
        { seq: 1, ts: Date.now() - 30000, source: 'ui', summary: 'สร้างปราสาทประธาน', sql_text: `UPDATE buildings SET roof_color = '${bp.roofA}' WHERE id = 1;` },
        { seq: 2, ts: Date.now() - 20000, source: 'ui', summary: `เปลี่ยนอากาศเป็น ${bp.weather}`, sql_text: `INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', '${bp.weather}');` },
        { seq: 3, ts: Date.now() - 10000, source: 'sql', summary: 'SQL Rune: ตั้งสีตะเกียง', sql_text: `UPDATE lanterns SET color = '${bp.lampColor}';` },
      ],
      stats: computeWorldStats(snap),
      thumbnail_data_url: null,
      is_public: true,
      visit_count: bp.visits,
      elo_rating: bp.elo,
      crown_rank: bp.crownRank ?? null,
      created_at: nowIso,
      updated_at: nowIso,
    }
  })

  const activeChallengeId = 'seed_challenge_active'
  const pastChallengeId = 'seed_challenge_past'

  const challenges: Challenge[] = [
    {
      id: activeChallengeId,
      slug: 'aurora-crystal-week-1',
      title: 'Aurora Crystal Citadel',
      thai_title: 'ศึกปราสาทคริสตัลใต้แสงเหนือ · สัปดาห์ที่ 1',
      theme_prompt: 'ประชันการออกแบบปราสาทลอยฟ้า แสงไฟ และของตกแต่งแฟนซีภายใต้งบเท่ากัน เพื่อทะยานขึ้นสู่ Crown Ring Top 10!',
      recommended_weather: 'aurora',
      budget: { maxIslands: 3, maxBuildings: 15, maxDecorations: 25, maxLanterns: 15 },
      status: 'active',
      starts_at: nowIso,
      ends_at: endsIso,
      created_at: nowIso,
    },
    {
      id: pastChallengeId,
      slug: 'sakura-dawn-week-0',
      title: 'Sakura Dawn Sanctuary',
      thai_title: 'วิหารซากุระยามรุ่งสาง · ซีซั่นปฐมฤกษ์',
      theme_prompt: 'สร้างสวนซากุระและน้ำตกลอยฟ้าในแสงอรุณรุ่งที่อบอุ่นและชวนฝันที่สุด',
      recommended_weather: 'dawn',
      budget: { maxIslands: 2, maxBuildings: 12, maxDecorations: 30, maxLanterns: 14 },
      status: 'completed',
      starts_at: pastStart,
      ends_at: pastEnd,
      winner_world_id: worlds[1].id,
      winner_title: worlds[1].title,
      winner_username: worlds[1].owner_username,
      created_at: pastStart,
    },
  ]

  const entries: StoredEntry[] = worlds.slice(0, 12).map((w, idx) => ({
    id: `seed_entry_${idx + 1}`,
    challenge_id: activeChallengeId,
    world_id: w.id,
    owner_id: w.owner_id,
    elo_rating: w.elo_rating,
    wins: Math.max(1, 14 - idx),
    losses: Math.max(1, Math.floor(idx / 2) + 1),
    matches: Math.max(2, 15 - Math.floor(idx / 2)),
    submitted_at: nowIso,
  }))

  const lanterns: GuestLantern[] = [
    {
      id: 'seed_gl_1',
      world_id: worlds[0].id,
      author_name: 'Namo',
      message: 'มังกรกับวงแหวนรูนใต้แสงเหนืออลังการมากครับ! 👑✨',
      color: 'cyan',
      orbit_angle: 0.6,
      orbit_height: 6.2,
      created_at: nowIso,
    },
    {
      id: 'seed_gl_2',
      world_id: worlds[0].id,
      author_name: 'Ploy',
      message: 'สมกับอันดับ #1 Crown Sky เลย!',
      color: 'purple',
      orbit_angle: 2.8,
      orbit_height: 7.4,
      created_at: nowIso,
    },
    {
      id: 'seed_gl_3',
      world_id: worlds[1].id,
      author_name: 'Mek',
      message: 'ซากุระกับแสงรุ่งสางละมุนมากกก 🌸',
      color: 'pink',
      orbit_angle: 1.4,
      orbit_height: 5.8,
      created_at: nowIso,
    },
  ]

  return { worlds, challenges, entries, lanterns }
}

export class LocalRepository implements CloudRepository {
  readonly mode = 'local' as const
  private storage: StorageLike
  private listeners = new Set<(session: AuthSession | null) => void>()

  constructor(storage?: StorageLike) {
    this.storage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : createMemoryStorage())
    this.ensureSeeded()
  }

  private readJson<T>(key: string, fallback: T): T {
    try {
      const raw = this.storage.getItem(key)
      if (!raw) return fallback
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback
      if (fallback !== null && typeof fallback === 'object' && !Array.isArray(fallback)) {
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback
      }
      return parsed as T
    } catch {
      return fallback
    }
  }

  private writeJson(key: string, value: unknown) {
    try {
      this.storage.setItem(key, JSON.stringify(value))
    } catch {
      // Ignore storage quota / private-browsing write errors gracefully
    }
  }

  private ensureSeeded() {
    let worlds = this.readJson<PublishedWorld[] | null>(KEYS.worlds, null)
    if (!worlds || worlds.length < 4) {
      const seed = createInitialSeedData()
      worlds = seed.worlds
      this.writeJson(KEYS.worlds, seed.worlds)
      this.writeJson(KEYS.challenges, seed.challenges)
      this.writeJson(KEYS.entries, seed.entries)
      this.writeJson(KEYS.lanterns, seed.lanterns)
    }

    const existingBridges = this.readJson<SkyBridge[] | null>(KEYS.bridges, null)
    if (!existingBridges && worlds.length >= 6) {
      const nowIso = new Date().toISOString()
      const seedBridges: SkyBridge[] = [
        {
          id: 'seed_bridge_1',
          from_world_id: worlds[0].id,
          to_world_id: worlds[1].id,
          from_slug: worlds[0].slug,
          to_slug: worlds[1].slug,
          from_title: worlds[0].title,
          to_title: worlds[1].title,
          requester_id: worlds[0].owner_id,
          bridge_type: 'sky_ferry',
          status: 'accepted',
          created_at: nowIso,
        },
        {
          id: 'seed_bridge_2',
          from_world_id: worlds[1].id,
          to_world_id: worlds[2].id,
          from_slug: worlds[1].slug,
          to_slug: worlds[2].slug,
          from_title: worlds[1].title,
          to_title: worlds[2].title,
          requester_id: worlds[1].owner_id,
          bridge_type: 'lantern_chain',
          status: 'accepted',
          created_at: nowIso,
        },
        {
          id: 'seed_bridge_3',
          from_world_id: worlds[3].id,
          to_world_id: worlds[4].id,
          from_slug: worlds[3].slug,
          to_slug: worlds[4].slug,
          from_title: worlds[3].title,
          to_title: worlds[4].title,
          requester_id: worlds[3].owner_id,
          bridge_type: 'timber',
          status: 'accepted',
          created_at: nowIso,
        },
      ]
      this.writeJson(KEYS.bridges, seedBridges)
    }

    const existingGuilds = this.readJson<SkyGuild[] | null>(KEYS.guilds, null)
    if (!existingGuilds && worlds.length >= 7) {
      const nowIso = new Date().toISOString()
      const toMember = (w: PublishedWorld, role: 'leader' | 'member'): SkyGuildMember => ({
        world_id: w.id,
        world_slug: w.slug,
        world_title: w.title,
        owner_id: w.owner_id,
        owner_username: w.owner_username,
        role,
        joined_at: nowIso,
      })
      const seedGuilds: SkyGuild[] = [
        {
          id: 'seed_guild_aurora',
          slug: 'order-of-the-aurora',
          name: 'Order of the Aurora',
          emblem: '✦',
          crest_color: '#66f5c2',
          owner_id: worlds[0].owner_id,
          member_world_ids: [worlds[0].id, worlds[1].id, worlds[2].id],
          members: [
            toMember(worlds[0], 'leader'),
            toMember(worlds[1], 'member'),
            toMember(worlds[2], 'member'),
          ],
          created_at: nowIso,
        },
        {
          id: 'seed_guild_vanguard',
          slug: 'skywright-vanguard',
          name: 'Skywright Vanguard',
          emblem: '⚔',
          crest_color: '#f2c27b',
          owner_id: worlds[3].owner_id,
          member_world_ids: [worlds[3].id, worlds[4].id, worlds[5].id],
          members: [
            toMember(worlds[3], 'leader'),
            toMember(worlds[4], 'member'),
            toMember(worlds[5], 'member'),
          ],
          created_at: nowIso,
        },
      ]
      this.writeJson(KEYS.guilds, seedGuilds)
    }
  }

  private notifyAuth(session: AuthSession | null) {
    for (const cb of this.listeners) cb(session)
  }

  private normalizeProfile(p: Partial<Profile> & { id: string; username: string; display_name: string }): Profile {
    return {
      id: p.id,
      username: p.username,
      display_name: p.display_name,
      avatar_url: p.avatar_url ?? null,
      stardust: typeof p.stardust === 'number' && Number.isFinite(p.stardust) ? p.stardust : ECONOMY.startingStardust,
      gems: typeof p.gems === 'number' && Number.isFinite(p.gems) ? p.gems : 0,
      ai_credits: typeof p.ai_credits === 'number' && Number.isFinite(p.ai_credits) ? p.ai_credits : 0,
      max_world_slots: typeof p.max_world_slots === 'number' && Number.isFinite(p.max_world_slots) ? p.max_world_slots : 2,
      first_topup_claimed: Boolean(p.first_topup_claimed),
      creator_credits: typeof p.creator_credits === 'number' && Number.isFinite(p.creator_credits) ? p.creator_credits : 0,
      creator_stardust_earned:
        typeof p.creator_stardust_earned === 'number' && Number.isFinite(p.creator_stardust_earned)
          ? p.creator_stardust_earned
          : 0,
      gem_debt: typeof p.gem_debt === 'number' && Number.isFinite(p.gem_debt) ? p.gem_debt : 0,
      account_frozen: Boolean(p.account_frozen),
      unlocked_items: Array.isArray(p.unlocked_items) ? p.unlocked_items : [],
      badges: Array.isArray(p.badges) ? p.badges : [],
      is_admin: Boolean(p.is_admin),
      created_at: p.created_at ?? new Date().toISOString(),
    }
  }

  private appendLedger(
    userId: string,
    currency: WalletCurrency,
    delta: number,
    balanceAfter: number,
    reason: string,
    refId?: string | null,
  ) {
    const all = this.readJson<Array<WalletLedgerEntry & { user_id: string }>>(KEYS.ledger, [])
    all.unshift({
      id: uid('led'),
      user_id: userId,
      currency,
      delta,
      balance_after: balanceAfter,
      reason,
      ref_id: refId ?? null,
      created_at: new Date().toISOString(),
    })
    this.writeJson(KEYS.ledger, all.slice(0, 200))
  }

  private grantSeasonXpLocal(userId: string, xp: number) {
    if (!Number.isFinite(xp) || xp <= 0) return
    const map = this.readJson<Record<string, SeasonProgress>>(KEYS.seasonProgress, {})
    const cur = map[userId] ?? {
      season_id: ACTIVE_SEASON_DEFAULT.id,
      xp: 120, // Match getActiveSeason() starter demo XP so first earn never drops XP
      has_premium: false,
      claimed_free_levels: [],
      claimed_premium_levels: [],
    }
    cur.xp += Math.round(xp)
    map[userId] = cur
    this.writeJson(KEYS.seasonProgress, map)
  }

  private persistProfile(profile: Profile) {
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    const u = users.find((x) => x.id === profile.id)
    if (u) {
      u.profile = profile
      this.writeJson(KEYS.users, users)
    }
    const cur = this.readJson<AuthSession | null>(KEYS.session, null)
    if (cur && cur.userId === profile.id) {
      const next: AuthSession = { ...cur, profile }
      this.writeJson(KEYS.session, next)
      this.notifyAuth(next)
    }
  }

  async getSession(): Promise<AuthSession | null> {
    const s = this.readJson<AuthSession | null>(KEYS.session, null)
    if (!s) return null
    return { ...s, profile: this.normalizeProfile(s.profile) }
  }

  onAuthChange(cb: (session: AuthSession | null) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  async signInWithGoogle(): Promise<AuthSession> {
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    let dev = users.find((u) => u.profile.username === 'sky_architect')
    if (!dev) {
      const id = uid('user')
      dev = {
        id,
        email: 'architect@local.sky',
        password: '',
        profile: this.normalizeProfile({
          id,
          username: 'sky_architect',
          display_name: 'Sky Architect',
          stardust: ECONOMY.startingStardust,
          unlocked_items: [],
          badges: ['Pioneer Architect'],
          is_admin: true,
        }),
      }
      users.push(dev)
      this.writeJson(KEYS.users, users)
    }
    dev.profile = this.normalizeProfile(dev.profile)
    const session: AuthSession = { userId: dev.id, email: dev.email, profile: dev.profile }
    this.writeJson(KEYS.session, session)
    this.notifyAuth(session)
    return session
  }

  async signInWithEmail(email: string, password: string): Promise<AuthSession> {
    const cleanEmail = email.trim().toLowerCase()
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    const found = users.find((u) => u.email === cleanEmail)
    if (!found) {
      throw new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง (ใน Local Mode กดสมัครใหม่หรือใช้ Quick Sign-In ได้เลย)')
    }
    const verified = await verifyLocalPassword(found.password, password)
    if (!verified.ok) {
      throw new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง (ใน Local Mode กดสมัครใหม่หรือใช้ Quick Sign-In ได้เลย)')
    }
    if (verified.needsUpgrade) {
      found.password = await hashLocalPassword(uid('salt'), password)
      this.writeJson(KEYS.users, users)
    }
    found.profile = this.normalizeProfile(found.profile)
    const session: AuthSession = { userId: found.id, email: found.email, profile: found.profile }
    this.writeJson(KEYS.session, session)
    this.notifyAuth(session)
    return session
  }

  async signUpWithEmail(
    email: string,
    password: string,
    rawUsername: string,
    displayName: string,
  ): Promise<AuthSession> {
    const cleanEmail = email.trim().toLowerCase()
    const username = sanitizeUsername(rawUsername)
    if (username.length < 3) throw new Error('ชื่อผู้ใช้ (@username) ต้องมีอย่างน้อย 3 ตัวอักษร (a-z, 0-9, _, -)')
    if (!cleanEmail.includes('@')) throw new Error('กรุณากรอกอีเมลให้ถูกต้อง')
    if (password.length < 4) throw new Error('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร')

    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    if (users.some((u) => u.email === cleanEmail)) throw new Error('อีเมลนี้มีบัญชีอยู่แล้ว')
    if (users.some((u) => u.profile.username === username)) throw new Error('ชื่อผู้ใช้ @' + username + ' ถูกใช้แล้ว')

    const id = uid('user')
    const passwordHash = await hashLocalPassword(uid('salt'), password)
    const user: StoredUser = {
      id,
      email: cleanEmail,
      password: passwordHash,
      profile: this.normalizeProfile({
        id,
        username,
        display_name: (displayName.trim() || username).slice(0, 40),
        stardust: ECONOMY.startingStardust,
        unlocked_items: [],
        badges: [],
        is_admin: false,
      }),
    }
    users.push(user)
    this.writeJson(KEYS.users, users)
    const session: AuthSession = { userId: id, email: cleanEmail, profile: user.profile }
    this.writeJson(KEYS.session, session)
    this.notifyAuth(session)
    return session
  }

  async signOut(): Promise<void> {
    this.storage.removeItem(KEYS.session)
    this.notifyAuth(null)
  }

  async toggleDevAdmin(): Promise<AuthSession | null> {
    const s = await this.getSession()
    if (!s) return null
    const updated: Profile = { ...s.profile, is_admin: !s.profile.is_admin }
    this.persistProfile(updated)
    return { ...s, profile: updated }
  }

  saveLocalDraft(snapshot: WorldSnapshot, actionLog: ActionLogRow[]): void {
    const bundle: DraftBundle = { snapshot, actionLog, savedAt: Date.now() }
    this.writeJson(KEYS.draft, bundle)
  }

  loadLocalDraft(): DraftBundle | null {
    const parsed = this.readJson<DraftBundle | null>(KEYS.draft, null)
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.snapshot ||
      !Array.isArray(parsed.snapshot.islands) ||
      !Array.isArray(parsed.snapshot.buildings) ||
      !Array.isArray(parsed.actionLog)
    ) {
      return null
    }
    return parsed
  }

  clearLocalDraft(): void {
    try {
      this.storage.removeItem(KEYS.draft)
    } catch {
      // ignore
    }
  }

  async saveWorld(input: SaveWorldInput): Promise<PublishedWorld> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนบันทึกขึ้นออนไลน์')

    const check = validateSnapshot(input.snapshot, input.actionLog, {
      unlockedItems: session.profile.unlocked_items,
    })
    if (!check.ok) throw new Error(check.errors[0])

    const slug = sanitizeSlug(input.slug)
    if (slug.length < 3) throw new Error('ลิงก์เกาะ (slug) ต้องมีอย่างน้อย 3 ตัวอักษร (a-z, 0-9, -)')

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const now = new Date().toISOString()
    // Enforce ownership when updating by worldId so one user can never overwrite another user's world
    const existingIdx = input.worldId
      ? worlds.findIndex((w) => w.id === input.worldId && w.owner_id === session.userId)
      : worlds.findIndex((w) => w.owner_id === session.userId && w.slug === slug)

    const prev = existingIdx >= 0 ? worlds[existingIdx] : null
    // Enforce global slug uniqueness (both across users AND across the same user's other worlds)
    const conflict = worlds.find((w) => w.slug === slug && w.id !== prev?.id)
    if (conflict) throw new Error(`ลิงก์ /visit/${slug} ถูกใช้งานแล้ว กรุณาเปลี่ยนชื่อลิงก์`)
    if (!prev) {
      const ownedCount = worlds.filter((w) => w.owner_id === session.userId).length
      const maxSlots = session.profile.max_world_slots ?? 2
      if (ownedCount >= maxSlots) {
        throw new Error(`World slot limit reached (${maxSlots} slots)`)
      }
    }
    const record: PublishedWorld = {
      id: prev ? prev.id : uid('world'),
      owner_id: session.userId,
      owner_username: session.profile.username,
      owner_display_name: session.profile.display_name,
      slug,
      title: (input.title.trim() || input.snapshot.meta.title).slice(0, 60),
      weather: input.snapshot.meta.weather,
      snapshot: input.snapshot,
      action_log: input.actionLog,
      stats: check.stats,
      thumbnail_data_url: input.thumbnailDataUrl ?? prev?.thumbnail_data_url ?? null,
      is_public: input.isPublic,
      gift_meta: input.giftMeta !== undefined ? input.giftMeta : (prev?.gift_meta ?? null),
      trophies: prev?.trophies ?? [],
      visit_count: prev ? prev.visit_count : 0,
      elo_rating: prev?.elo_rating ?? 1200,
      crown_rank: prev?.crown_rank ?? null,
      created_at: prev ? prev.created_at : now,
      updated_at: now,
    }

    if (existingIdx >= 0) worlds[existingIdx] = record
    else worlds.unshift(record)
    this.writeJson(KEYS.worlds, worlds)
    return record
  }

  async getMyWorlds(): Promise<PublishedWorld[]> {
    const session = await this.getSession()
    if (!session) return []
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    return worlds.filter((w) => w.owner_id === session.userId)
  }

  async getWorldBySlug(slug: string): Promise<PublishedWorld | null> {
    const clean = sanitizeSlug(slug)
    const session = await this.getSession()
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const found = worlds.find((w) => w.slug === clean)
    if (!found) return null
    if (!found.is_public && found.owner_id !== session?.userId) return null
    return found
  }

  async getWorldByUsername(username: string): Promise<PublishedWorld | null> {
    const clean = sanitizeUsername(username)
    const session = await this.getSession()
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const found = worlds.find(
      (w) => w.owner_username === clean && (w.is_public || w.owner_id === session?.userId),
    )
    return found ?? null
  }

  async listPublicWorlds(sort: 'recent' | 'popular' | 'elo' = 'popular'): Promise<PublishedWorld[]> {
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, []).filter((w) => w.is_public)
    if (sort === 'elo') {
      return [...worlds].sort((a, b) => (b.elo_rating ?? 1200) - (a.elo_rating ?? 1200))
    }
    if (sort === 'popular') {
      return [...worlds].sort((a, b) => b.visit_count - a.visit_count)
    }
    return [...worlds].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async listAllWorldsForAdmin(): Promise<PublishedWorld[]> {
    const session = await this.getSession()
    if (!session?.profile.is_admin) return []
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    return [...worlds].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async incrementVisit(worldId: string): Promise<void> {
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const w = worlds.find((item) => item.id === worldId)
    if (w) {
      w.visit_count += 1
      this.writeJson(KEYS.worlds, worlds)
    }
  }

  async listGuestLanterns(worldId: string): Promise<GuestLantern[]> {
    const all = this.readJson<GuestLantern[]>(KEYS.lanterns, [])
    return all.filter((l) => l.world_id === worldId)
  }

  async releaseGuestLantern(worldId: string, input: ReleaseLanternInput): Promise<GuestLantern> {
    const err = validateLanternInput(input)
    if (err) throw new Error(err)

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const target = worlds.find((w) => w.id === worldId && w.is_public)
    if (!target) throw new Error('ไม่พบเกาะสาธารณะนี้')

    const session = await this.getSession()
    const tier = input.tier ?? 'standard'
    const spec = getPaidLanternSpec(tier)
    let creatorReward = 0
    if (tier !== 'standard') {
      if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนส่งโคมพรีเมียม')
      const curGems = session.profile.gems ?? 0
      if (curGems < spec.costGems) throw new Error('Not enough Astral Gems')
      const nextGems = curGems - spec.costGems
      this.persistProfile({ ...session.profile, gems: nextGems })
      this.appendLedger(session.userId, 'gems', -spec.costGems, nextGems, 'premium_lantern', worldId)

      if (target.owner_id !== session.userId && spec.creatorStardustReward > 0) {
        creatorReward = spec.creatorStardustReward
        const users = this.readJson<StoredUser[]>(KEYS.users, [])
        const ownerUser = users.find((u) => u.id === target.owner_id)
        if (ownerUser) {
          ownerUser.profile = this.normalizeProfile(ownerUser.profile)
          ownerUser.profile.stardust += creatorReward
          ownerUser.profile.creator_stardust_earned = (ownerUser.profile.creator_stardust_earned ?? 0) + creatorReward
          this.writeJson(KEYS.users, users)
          this.appendLedger(ownerUser.id, 'stardust', creatorReward, ownerUser.profile.stardust, 'lantern_tip_received', worldId)
        }
      }
    }

    const all = this.readJson<GuestLantern[]>(KEYS.lanterns, [])
    const existingCount = all.filter((l) => l.world_id === worldId).length

    const lantern: GuestLantern = {
      id: uid('gl'),
      world_id: worldId,
      author_name: input.authorName.trim(),
      author_user_id: session?.userId ?? null,
      message: input.message.trim(),
      color: input.color || 'warm',
      tier,
      gems_spent: spec.costGems,
      creator_reward_stardust: creatorReward,
      orbit_angle: (existingCount * 1.45 + Math.random() * 0.5) % (Math.PI * 2),
      orbit_height: 5.0 + (existingCount % 5) * 1.15,
      created_at: new Date().toISOString(),
    }
    all.unshift(lantern)
    this.writeJson(KEYS.lanterns, all)
    return lantern
  }

  async deleteGuestLantern(worldId: string, lanternId: string): Promise<void> {
    const session = await this.getSession()
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const w = worlds.find((item) => item.id === worldId)
    if (!w || !session || w.owner_id !== session.userId) {
      throw new Error('เฉพาะเจ้าของเกาะเท่านั้นที่ลบโคมเยี่ยมเยียนได้')
    }
    const all = this.readJson<GuestLantern[]>(KEYS.lanterns, [])
    this.writeJson(
      KEYS.lanterns,
      all.filter((l) => !(l.world_id === worldId && l.id === lanternId)),
    )
  }

  /* ==================== PHASE 2 METHODS ==================== */

  async listSharedSkyWorlds(limit = 30): Promise<PublishedWorld[]> {
    const pub = await this.listPublicWorlds('elo')
    return pub.slice(0, limit)
  }

  async listChallenges(): Promise<Challenge[]> {
    const list = this.readJson<Challenge[]>(KEYS.challenges, [])
    return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at))
  }

  async getActiveChallenge(): Promise<Challenge | null> {
    const list = await this.listChallenges()
    return list.find((c) => c.status === 'active' || c.status === 'voting') ?? list[0] ?? null
  }

  async listChallengeEntries(challengeId: string): Promise<ChallengeEntry[]> {
    const raw = this.readJson<StoredEntry[]>(KEYS.entries, []).filter((e) => e.challenge_id === challengeId)
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const worldMap = new Map(worlds.map((w) => [w.id, w]))

    const hydrated: ChallengeEntry[] = raw
      .map((e) => {
        const w = worldMap.get(e.world_id)
        if (!w || !w.is_public) return null
        const frozenWorld: PublishedWorld = e.submitted_snapshot
          ? {
              ...w,
              snapshot: e.submitted_snapshot,
              weather: e.submitted_weather ?? e.submitted_snapshot.meta.weather,
              stats: e.submitted_stats ?? computeWorldStats(e.submitted_snapshot),
            }
          : w
        return { ...e, world: frozenWorld }
      })
      .filter((x): x is ChallengeEntry => Boolean(x))
      .sort((a, b) => b.elo_rating - a.elo_rating || b.wins - a.wins)

    return hydrated.map((e, i) => ({ ...e, rank: i + 1 }))
  }

  async submitChallengeEntry(
    challengeId: string,
    worldId: string,
  ): Promise<{ entry: ChallengeEntry; stardustAwarded: number }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนส่งเกาะเข้าประกวด')

    const challenges = this.readJson<Challenge[]>(KEYS.challenges, [])
    const ch = challenges.find((c) => c.id === challengeId)
    if (!ch) throw new Error('ไม่พบโจทย์แข่งขันนี้')
    if (ch.status !== 'active') throw new Error('รอบแข่งขันนี้ปิดรับผลงานแล้ว')

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const world = worlds.find((w) => w.id === worldId && w.owner_id === session.userId)
    if (!world) throw new Error('ไม่พบเกาะของคุณ กรุณากด Save & Share ก่อนส่งเข้าประกวด')
    if (!world.is_public) throw new Error('กรุณาตั้งค่าเกาะเป็น "สาธารณะ" ก่อนส่งเข้าประกวด')

    const budgetCheck = validateChallengeEntry(world.snapshot, ch.budget)
    if (!budgetCheck.ok) {
      throw new Error(`เกาะเกินงบแข่งขันรอบนี้: ${budgetCheck.errors.join(' · ')}`)
    }

    const allEntries = this.readJson<StoredEntry[]>(KEYS.entries, [])
    const existingIdx = allEntries.findIndex(
      (e) => e.challenge_id === challengeId && e.owner_id === session.userId,
    )

    const frozenSnapshot = JSON.parse(JSON.stringify(world.snapshot)) as WorldSnapshot
    const frozenStats = computeWorldStats(frozenSnapshot)
    const frozenWorld: PublishedWorld = {
      ...world,
      snapshot: frozenSnapshot,
      weather: world.weather,
      stats: frozenStats,
    }

    let stardustAwarded = 0
    let saved: StoredEntry
    if (existingIdx >= 0) {
      saved = {
        ...allEntries[existingIdx],
        world_id: world.id,
        submitted_at: new Date().toISOString(),
        submitted_snapshot: frozenSnapshot,
        submitted_weather: world.weather,
        submitted_stats: frozenStats,
      }
      allEntries[existingIdx] = saved
    } else {
      saved = {
        id: uid('entry'),
        challenge_id: challengeId,
        world_id: world.id,
        owner_id: session.userId,
        elo_rating: world.elo_rating || 1200,
        wins: 0,
        losses: 0,
        matches: 0,
        submitted_at: new Date().toISOString(),
        submitted_snapshot: frozenSnapshot,
        submitted_weather: world.weather,
        submitted_stats: frozenStats,
      }
      allEntries.push(saved)
      stardustAwarded = ECONOMY.rewardSubmitChallenge
      this.persistProfile({ ...session.profile, stardust: session.profile.stardust + stardustAwarded })
    }

    this.writeJson(KEYS.entries, allEntries)
    return { entry: { ...saved, world: frozenWorld }, stardustAwarded }
  }

  async getNextDuelMatchup(challengeId: string, recentPairKeys: string[] = []): Promise<DuelMatchup | null> {
    const challenges = this.readJson<Challenge[]>(KEYS.challenges, [])
    const ch = challenges.find((c) => c.id === challengeId)
    if (!ch) return null

    const session = await this.getSession()
    const entries = (await this.listChallengeEntries(challengeId)).filter(
      (e) => !session || e.owner_id !== session.userId,
    )
    if (entries.length < 2) return null

    const recent = new Set(recentPairKeys)
    const pairKey = (a: string, b: string) => [a, b].sort().join('::')

    // Exclude pairs already judged today by this voter (matches castDuelVote dedup)
    const voterKey = session?.userId ?? 'guest_local_voter'
    const today = todayKey()
    const votedToday = new Set(
      this.readJson<StoredVote[]>(KEYS.votes, [])
        .filter((v) => v.challenge_id === challengeId && v.voter_id === voterKey && v.day === today)
        .map((v) => pairKey(v.winner_entry_id, v.loser_entry_id)),
    )

    // Build candidate pairs preferring close-Elo and non-recent matchups
    const candidates: { a: ChallengeEntry; b: ChallengeEntry; score: number }[] = []
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i]
        const b = entries[j]
        const key = pairKey(a.id, b.id)
        if (votedToday.has(key)) continue
        const eloDiff = Math.abs(a.elo_rating - b.elo_rating)
        const penalty = recent.has(key) ? 1000 : 0
        const score = penalty + eloDiff * 0.5 + (a.matches + b.matches) * 6 + Math.random() * 80
        candidates.push({ a, b, score })
      }
    }
    if (candidates.length === 0) return null
    candidates.sort((x, y) => x.score - y.score)
    const pick = candidates[0]
    const flip = Math.random() < 0.5
    return {
      challenge: ch,
      entryA: flip ? pick.b : pick.a,
      entryB: flip ? pick.a : pick.b,
    }
  }

  async castDuelVote(
    challengeId: string,
    winnerEntryId: string,
    loserEntryId: string,
  ): Promise<DuelVoteResult> {
    if (winnerEntryId === loserEntryId) throw new Error('ไม่สามารถโหวตเกาะเดียวกันได้')

    const session = await this.getSession()
    const challenges = this.readJson<Challenge[]>(KEYS.challenges, [])
    const ch = challenges.find((c) => c.id === challengeId)
    if (!ch || (ch.status !== 'active' && ch.status !== 'voting')) {
      throw new Error('This contest is not open for voting')
    }
    const entries = this.readJson<StoredEntry[]>(KEYS.entries, [])
    const win = entries.find((e) => e.id === winnerEntryId && e.challenge_id === challengeId)
    const lose = entries.find((e) => e.id === loserEntryId && e.challenge_id === challengeId)
    if (!win || !lose) throw new Error('ไม่พบคู่แข่งขันที่ต้องการโหวต')

    if (session && (win.owner_id === session.userId || lose.owner_id === session.userId)) {
      throw new Error('ไม่สามารถโหวตในคู่ที่มีเกาะของตัวเองได้')
    }

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const winWorld = worlds.find((w) => w.id === win.world_id)
    const loseWorld = worlds.find((w) => w.id === lose.world_id)
    if (!winWorld?.is_public || !loseWorld?.is_public) {
      throw new Error('World must be public')
    }

    const voterKey = session?.userId ?? 'guest_local_voter'
    const votes = this.readJson<StoredVote[]>(KEYS.votes, [])
    const today = todayKey()
    const pairKey = [winnerEntryId, loserEntryId].sort().join('::')
    if (
      votes.some(
        (v) =>
          v.challenge_id === challengeId &&
          v.voter_id === voterKey &&
          v.day === today &&
          [v.winner_entry_id, v.loser_entry_id].sort().join('::') === pairKey,
      )
    ) {
      throw new Error('You already judged this pair today')
    }

    const winBefore = win.elo_rating
    const loseBefore = lose.elo_rating
    const { winnerAfter, loserAfter } = computeEloUpdate(winBefore, loseBefore)

    win.elo_rating = winnerAfter
    win.wins += 1
    win.matches += 1
    lose.elo_rating = loserAfter
    lose.losses += 1
    lose.matches += 1
    this.writeJson(KEYS.entries, entries)

    winWorld.elo_rating = winnerAfter
    loseWorld.elo_rating = loserAfter
    this.writeJson(KEYS.worlds, worlds)

    // Daily Stardust award
    const dailyEarned = votes
      .filter((v) => v.voter_id === voterKey && v.day === today)
      .reduce((acc, v) => acc + v.stardust_awarded, 0)

    const award = session ? Math.min(ECONOMY.rewardVote, Math.max(0, ECONOMY.dailyVoteCap - dailyEarned)) : 0

    votes.push({
      id: uid('vote'),
      challenge_id: challengeId,
      voter_id: voterKey,
      winner_entry_id: winnerEntryId,
      loser_entry_id: loserEntryId,
      stardust_awarded: award,
      day: today,
      created_at: new Date().toISOString(),
    })
    this.writeJson(KEYS.votes, votes)

    let newBalance = session?.profile.stardust ?? 0
    if (session && award > 0) {
      newBalance = session.profile.stardust + award
      this.persistProfile({ ...session.profile, stardust: newBalance })
      this.appendLedger(session.userId, 'stardust', award, newBalance, 'duel_vote', challengeId)
      this.grantSeasonXpLocal(session.userId, 25)
    }

    return {
      winnerEntryId,
      loserEntryId,
      winnerTitle: winWorld?.title ?? 'Castle A',
      loserTitle: loseWorld?.title ?? 'Castle B',
      winnerUsername: winWorld?.owner_username ?? 'architect',
      loserUsername: loseWorld?.owner_username ?? 'architect',
      winnerEloBefore: winBefore,
      winnerEloAfter: winnerAfter,
      loserEloBefore: loseBefore,
      loserEloAfter: loserAfter,
      winnerAltitudeAfter: eloToSkyAltitude(winnerAfter),
      stardustAwarded: award,
      newStardustBalance: newBalance,
      dailyStardustEarned: dailyEarned + award,
    }
  }

  async unlockCosmetic(itemKey: string): Promise<{ stardust: number; gems?: number; unlocked_items: string[] }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนปลดล็อกของแต่งจากร้าน Stardust')

    const check = canPurchaseCosmetic(
      itemKey,
      session.profile.stardust,
      session.profile.unlocked_items,
      session.profile.gems ?? 0,
    )
    if (!check.ok || !check.item) throw new Error(check.error ?? 'ไม่สามารถปลดล็อกได้')

    const nextUnlocked = [...session.profile.unlocked_items, check.item.key]
    if (check.item.currency === 'gems') {
      const nextGems = (session.profile.gems ?? 0) - check.item.cost
      this.persistProfile({ ...session.profile, gems: nextGems, unlocked_items: nextUnlocked })
      this.appendLedger(session.userId, 'gems', -check.item.cost, nextGems, 'unlock_cosmetic', check.item.key)
      return { stardust: session.profile.stardust, gems: nextGems, unlocked_items: nextUnlocked }
    }
    const nextStardust = session.profile.stardust - check.item.cost
    this.persistProfile({ ...session.profile, stardust: nextStardust, unlocked_items: nextUnlocked })
    this.appendLedger(session.userId, 'stardust', -check.item.cost, nextStardust, 'unlock_cosmetic', check.item.key)
    return { stardust: nextStardust, gems: session.profile.gems ?? 0, unlocked_items: nextUnlocked }
  }

  async createChallenge(input: CreateChallengeInput): Promise<Challenge> {
    const session = await this.getSession()
    if (!session?.profile.is_admin) throw new Error('ต้องใช้สิทธิ์ Admin เพื่อสร้างโจทย์แข่งขัน')

    const slug = sanitizeSlug(input.slug || input.title)
    if (slug.length < 3) throw new Error('Slug โจทย์ต้องมีอย่างน้อย 3 ตัวอักษร')

    const challenges = this.readJson<Challenge[]>(KEYS.challenges, [])
    if (challenges.some((c) => c.slug === slug)) throw new Error(`มีโจทย์ slug "${slug}" อยู่แล้ว`)

    const durationDays = Number.isFinite(input.durationDays) ? Math.max(1, Math.min(90, Math.round(input.durationDays))) : 7
    const now = new Date()
    const ch: Challenge = {
      id: uid('ch'),
      slug,
      title: input.title.trim(),
      thai_title: input.thai_title.trim() || input.title.trim(),
      theme_prompt: input.theme_prompt.trim(),
      recommended_weather: input.recommended_weather,
      budget: input.budget,
      status: 'active',
      starts_at: now.toISOString(),
      ends_at: new Date(now.getTime() + durationDays * 24 * 3600 * 1000).toISOString(),
      created_at: now.toISOString(),
    }
    challenges.unshift(ch)
    this.writeJson(KEYS.challenges, challenges)
    return ch
  }

  async updateChallengeStatus(challengeId: string, status: ChallengeStatus): Promise<Challenge> {
    const session = await this.getSession()
    if (!session?.profile.is_admin) throw new Error('ต้องใช้สิทธิ์ Admin')
    const challenges = this.readJson<Challenge[]>(KEYS.challenges, [])
    const ch = challenges.find((c) => c.id === challengeId)
    if (!ch) throw new Error('ไม่พบโจทย์นี้')
    if (ch.status === 'completed') throw new Error('Contest already finalised')
    ch.status = status
    this.writeJson(KEYS.challenges, challenges)
    return ch
  }

  async finalizeChallenge(challengeId: string): Promise<{ challenge: Challenge; top3: ChallengeEntry[] }> {
    const session = await this.getSession()
    if (!session?.profile.is_admin) throw new Error('ต้องใช้สิทธิ์ Admin เพื่อปิดรอบและแจกรางวัล')

    const challenges = this.readJson<Challenge[]>(KEYS.challenges, [])
    const ch = challenges.find((c) => c.id === challengeId)
    if (!ch) throw new Error('ไม่พบโจทย์นี้')
    if (ch.status === 'completed') throw new Error('Contest already finalised')

    const ranked = await this.listChallengeEntries(challengeId)
    const top3 = ranked.slice(0, 3)

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    for (const w of worlds) w.crown_rank = null

    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    const payouts = [ECONOMY.rewardChampionTop1, ECONOMY.rewardChampionTop2, ECONOMY.rewardChampionTop3]

    const trophies = this.readJson<WorldTrophy[]>(KEYS.trophies, [])
    top3.forEach((entry, idx) => {
      const rank = idx + 1
      const trophyTitle = `Top #${rank} · ${ch.title}`
      const w = worlds.find((x) => x.id === entry.world_id)
      if (w) {
        w.crown_rank = rank
        const trophy: WorldTrophy = {
          id: uid('trophy'),
          world_id: w.id,
          challenge_id: ch.id,
          rank,
          title: trophyTitle,
          awarded_at: new Date().toISOString(),
        }
        if (!trophies.some((t) => t.challenge_id === ch.id && t.world_id === w.id)) {
          trophies.unshift(trophy)
        }
        w.trophies = trophies.filter((t) => t.world_id === w.id)
      }
      const u = users.find((x) => x.id === entry.owner_id)
      if (u) {
        u.profile = this.normalizeProfile(u.profile)
        u.profile.stardust += payouts[idx]
        u.profile.badges = [...u.profile.badges, trophyTitle]
        this.appendLedger(u.id, 'stardust', payouts[idx], u.profile.stardust, 'challenge_prize', ch.id)
        if (session.userId === u.id) {
          this.persistProfile(u.profile)
        }
      }
    })
    this.writeJson(KEYS.trophies, trophies)

    if (top3[0]) {
      ch.winner_world_id = top3[0].world_id
      ch.winner_title = top3[0].world.title
      ch.winner_username = top3[0].world.owner_username
    }
    ch.status = 'completed'

    this.writeJson(KEYS.worlds, worlds)
    this.writeJson(KEYS.users, users)
    this.writeJson(KEYS.challenges, challenges)
    return { challenge: ch, top3 }
  }

  async toggleWorldVisibility(worldId: string, isPublic: boolean): Promise<PublishedWorld> {
    const session = await this.getSession()
    if (!session?.profile.is_admin) throw new Error('ต้องใช้สิทธิ์ Admin')
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const w = worlds.find((x) => x.id === worldId)
    if (!w) throw new Error('ไม่พบเกาะนี้')
    w.is_public = isPublic
    this.writeJson(KEYS.worlds, worlds)
    return w
  }

  /* ==================== PHASE 3: SKY BRIDGES, GUILDS & BLITZ REWARDS ==================== */

  async listSkyBridges(): Promise<SkyBridge[]> {
    return this.readJson<SkyBridge[]>(KEYS.bridges, [])
  }

  async requestSkyBridge(
    fromWorldId: string,
    toWorldId: string,
    bridgeType: SkyBridgeType,
  ): Promise<SkyBridge> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนขอเชื่อมสะพานลอยฟ้า')
    if (fromWorldId === toWorldId) throw new Error('ไม่สามารถเชื่อมสะพานกับเกาะเดียวกันได้')

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const fromW = worlds.find((w) => w.id === fromWorldId)
    const toW = worlds.find((w) => w.id === toWorldId)
    if (!fromW || !toW) throw new Error('ไม่พบเกาะต้นทางหรือปลายทาง')
    if (fromW.owner_id !== session.userId) throw new Error('กรุณาเลือกเกาะของคุณเป็นต้นทาง')

    const bridges = this.readJson<SkyBridge[]>(KEYS.bridges, [])
    const dup = bridges.find(
      (b) =>
        b.status !== 'rejected' &&
        ((b.from_world_id === fromWorldId && b.to_world_id === toWorldId) ||
          (b.from_world_id === toWorldId && b.to_world_id === fromWorldId)),
    )
    if (dup) throw new Error('มีสะพานหรือคำขอเชื่อมระหว่างสองเกาะนี้อยู่แล้ว')

    // In Local Mode, requests to NPC/seeded castles auto-stay pending so users can inspect or test-accept them
    const bridge: SkyBridge = {
      id: `bridge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      from_world_id: fromW.id,
      to_world_id: toW.id,
      from_slug: fromW.slug,
      to_slug: toW.slug,
      from_title: fromW.title,
      to_title: toW.title,
      requester_id: session.userId,
      bridge_type: bridgeType,
      status: 'pending',
      created_at: new Date().toISOString(),
    }
    bridges.unshift(bridge)
    this.writeJson(KEYS.bridges, bridges)
    return bridge
  }

  async respondSkyBridge(bridgeId: string, accept: boolean): Promise<SkyBridge> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const bridges = this.readJson<SkyBridge[]>(KEYS.bridges, [])
    const b = bridges.find((x) => x.id === bridgeId)
    if (!b) throw new Error('ไม่พบคำขอสะพานนี้')
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const toW = worlds.find((w) => w.id === b.to_world_id)
    const isTargetOwner = Boolean(toW && toW.owner_id === session.userId && b.requester_id !== session.userId)
    const isLocalNpcDemo = Boolean(toW && toW.owner_id.startsWith('seed_user_') && (b.requester_id === session.userId || session.profile.is_admin))
    if (!isTargetOwner && !isLocalNpcDemo) {
      throw new Error('เฉพาะเจ้าของเกาะปลายทางเท่านั้นที่ตอบรับคำขอสะพานนี้ได้')
    }
    b.status = accept ? 'accepted' : 'rejected'
    this.writeJson(KEYS.bridges, bridges)
    return b
  }

  async removeSkyBridge(bridgeId: string): Promise<void> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const bridges = this.readJson<SkyBridge[]>(KEYS.bridges, [])
    const target = bridges.find((b) => b.id === bridgeId)
    if (!target) return
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const ownsEndpoint = worlds.some(
      (w) => (w.id === target.from_world_id || w.id === target.to_world_id) && w.owner_id === session.userId,
    )
    if (target.requester_id !== session.userId && !ownsEndpoint && !session.profile.is_admin) {
      throw new Error('คุณไม่มีสิทธิ์ยกเลิกสะพานนี้')
    }
    this.writeJson(KEYS.bridges, bridges.filter((b) => b.id !== bridgeId))
  }

  async listSkyGuilds(): Promise<SkyGuild[]> {
    return this.readJson<SkyGuild[]>(KEYS.guilds, [])
  }

  async createSkyGuild(input: CreateSkyGuildInput): Promise<SkyGuild> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนสร้าง Sky Guild')
    const name = input.name.trim()
    if (name.length < 2 || name.length > 40) {
      throw new Error('ชื่อกิลด์ต้องมีความยาว 2–40 ตัวอักษร')
    }
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const world = worlds.find((w) => w.id === input.worldId && w.owner_id === session.userId)
    if (!world) throw new Error('กรุณาบันทึกเกาะของคุณขึ้น Shared Sky ก่อนสร้างกิลด์')

    const guilds = this.readJson<SkyGuild[]>(KEYS.guilds, [])
    const alreadyIn = guilds.find((g) => g.member_world_ids.includes(world.id))
    if (alreadyIn) throw new Error(`เกาะนี้อยู่ในกิลด์ "${alreadyIn.name}" แล้ว กรุณาออกก่อนสร้างกิลด์ใหม่`)

    const nowIso = new Date().toISOString()
    const slug = sanitizeSlug(name) || `guild-${Date.now().toString(36)}`
    const guild: SkyGuild = {
      id: `guild_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      slug,
      name,
      emblem: input.emblem || '✦',
      crest_color: input.crestColor || '#7be8ff',
      owner_id: session.userId,
      member_world_ids: [world.id],
      members: [
        {
          world_id: world.id,
          world_slug: world.slug,
          world_title: world.title,
          owner_id: session.userId,
          owner_username: session.profile.username,
          role: 'leader',
          joined_at: nowIso,
        },
      ],
      created_at: nowIso,
    }
    guilds.unshift(guild)
    this.writeJson(KEYS.guilds, guilds)
    return guild
  }

  async joinSkyGuild(guildId: string, worldId: string): Promise<SkyGuild> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนเข้าร่วมกิลด์')
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const world = worlds.find((w) => w.id === worldId && w.owner_id === session.userId)
    if (!world) throw new Error('กรุณาบันทึกเกาะของคุณก่อนเข้าร่วมกิลด์')

    const guilds = this.readJson<SkyGuild[]>(KEYS.guilds, [])
    const existingMembership = guilds.find((g) => g.member_world_ids.includes(world.id))
    if (existingMembership) {
      throw new Error(`เกาะนี้อยู่ในกิลด์ "${existingMembership.name}" อยู่แล้ว`)
    }
    const target = guilds.find((g) => g.id === guildId)
    if (!target) throw new Error('ไม่พบกิลด์นี้')
    if (target.member_world_ids.length >= 5) {
      throw new Error('กิลด์นี้เต็มแล้ว (สูงสุด 5 เกาะต่อกิลด์)')
    }

    target.member_world_ids.push(world.id)
    target.members.push({
      world_id: world.id,
      world_slug: world.slug,
      world_title: world.title,
      owner_id: session.userId,
      owner_username: session.profile.username,
      role: 'member',
      joined_at: new Date().toISOString(),
    })
    this.writeJson(KEYS.guilds, guilds)
    return target
  }

  async leaveSkyGuild(guildId: string, worldId: string): Promise<void> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const guilds = this.readJson<SkyGuild[]>(KEYS.guilds, [])
    const idx = guilds.findIndex((g) => g.id === guildId)
    if (idx < 0) return
    const g = guilds[idx]
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const ownsWorld = worlds.some((w) => w.id === worldId && w.owner_id === session.userId)
    if (!ownsWorld && g.owner_id !== session.userId && !session.profile.is_admin) {
      throw new Error('คุณไม่มีสิทธิ์ถอดเกาะนี้ออกจากกิลด์')
    }
    g.member_world_ids = g.member_world_ids.filter((id) => id !== worldId)
    g.members = g.members.filter((m) => m.world_id !== worldId)
    if (g.member_world_ids.length === 0) {
      guilds.splice(idx, 1)
    }
    this.writeJson(KEYS.guilds, guilds)
  }

  async awardBlitzReward(
    placement: number,
    participants: number,
  ): Promise<{ stardustAwarded: number; newBalance: number }> {
    const reward =
      participants < 2
        ? 15
        : placement <= 1
          ? 80
          : placement === 2
            ? 50
            : placement === 3
              ? 35
              : 20

    const session = await this.getSession()
    // Guests have no balance to credit: report nothing rather than a reward they never receive
    if (!session) return { stardustAwarded: 0, newBalance: 0 }

    const updated = this.normalizeProfile({
      ...session.profile,
      stardust: session.profile.stardust + reward,
    })
    this.persistProfile(updated)
    this.appendLedger(session.userId, 'stardust', reward, updated.stardust, 'blitz_match_reward')
    this.grantSeasonXpLocal(session.userId, 40)
    return { stardustAwarded: reward, newBalance: updated.stardust }
  }

  /* ==================== PRODUCTION TRUST, MODERATION & PDPA ==================== */

  async listPublicWorldSummaries(sort: 'recent' | 'popular' | 'elo' = 'popular', limit = 40): Promise<PublishedWorld[]> {
    const list = await this.listPublicWorlds(sort)
    return list.slice(0, limit)
  }

  async reportContent(targetType: ContentReportTarget, targetId: string, reason: string): Promise<ContentReport> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนแจ้งรายงาน')
    const clean = reason.trim()
    if (clean.length < 3 || clean.length > 300) throw new Error('กรุณาระบุเหตุผล 3–300 ตัวอักษร')
    const reports = this.readJson<ContentReport[]>(KEYS.reports, [])
    const rep: ContentReport = {
      id: uid('rep'),
      reporter_id: session.userId,
      target_type: targetType,
      target_id: targetId,
      reason: clean,
      status: 'open',
      created_at: new Date().toISOString(),
    }
    reports.unshift(rep)
    this.writeJson(KEYS.reports, reports)
    return rep
  }

  async listContentReports(): Promise<ContentReport[]> {
    const session = await this.getSession()
    if (!session) return []
    const all = this.readJson<ContentReport[]>(KEYS.reports, [])
    return session.profile.is_admin ? all : all.filter((r) => r.reporter_id === session.userId)
  }

  async resolveContentReport(
    reportId: string,
    status: Exclude<ContentReportStatus, 'open'>,
    note?: string,
  ): Promise<void> {
    const session = await this.getSession()
    if (!session?.profile.is_admin) throw new Error('Admin privileges required')
    const reports = this.readJson<ContentReport[]>(KEYS.reports, [])
    const target = reports.find((r) => r.id === reportId)
    if (!target) throw new Error('ไม่พบรายการรายงาน')
    target.status = status
    target.resolution_note = note ?? null
    target.resolved_at = new Date().toISOString()
    this.writeJson(KEYS.reports, reports)
  }

  async deleteMyAccountData(): Promise<{ deleted: boolean; worldsRemoved: number }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const uidToDelete = session.userId
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const removedWorldIds = new Set(worlds.filter((w) => w.owner_id === uidToDelete).map((w) => w.id))
    const removed = removedWorldIds.size
    this.writeJson(KEYS.worlds, worlds.filter((w) => w.owner_id !== uidToDelete))
    this.writeJson(
      KEYS.lanterns,
      this.readJson<GuestLantern[]>(KEYS.lanterns, []).filter(
        (l) => l.author_user_id !== uidToDelete && !removedWorldIds.has(l.world_id),
      ),
    )
    this.writeJson(
      KEYS.entries,
      this.readJson<StoredEntry[]>(KEYS.entries, []).filter(
        (e) => e.owner_id !== uidToDelete && !removedWorldIds.has(e.world_id),
      ),
    )
    this.writeJson(
      KEYS.bridges,
      this.readJson<SkyBridge[]>(KEYS.bridges, []).filter(
        (b) => b.requester_id !== uidToDelete && !removedWorldIds.has(b.from_world_id) && !removedWorldIds.has(b.to_world_id),
      ),
    )
    const guilds = this.readJson<SkyGuild[]>(KEYS.guilds, [])
      .filter((g) => g.owner_id !== uidToDelete)
      .map((g) => ({
        ...g,
        member_world_ids: g.member_world_ids.filter((id) => !removedWorldIds.has(id)),
        members: g.members.filter((m) => m.owner_id !== uidToDelete && !removedWorldIds.has(m.world_id)),
      }))
      .filter((g) => g.member_world_ids.length > 0)
    this.writeJson(KEYS.guilds, guilds)
    this.writeJson(
      KEYS.reports,
      this.readJson<ContentReport[]>(KEYS.reports, []).filter((r) => r.reporter_id !== uidToDelete),
    )
    this.writeJson(
      KEYS.blueprints,
      this.readJson<BlueprintItem[]>(KEYS.blueprints, []).filter((bp) => bp.creator_id !== uidToDelete),
    )
    this.writeJson(
      KEYS.orders,
      this.readJson<TopUpOrder[]>(KEYS.orders, []).filter((o) => o.user_id !== uidToDelete),
    )
    this.writeJson(
      KEYS.ledger,
      this.readJson<Array<WalletLedgerEntry & { user_id: string }>>(KEYS.ledger, []).filter(
        (l) => l.user_id !== uidToDelete,
      ),
    )
    this.writeJson(
      KEYS.votes,
      this.readJson<StoredVote[]>(KEYS.votes, []).filter((v) => v.voter_id !== uidToDelete),
    )
    this.writeJson(
      KEYS.redeems,
      this.readJson<string[]>(KEYS.redeems, []).filter((k) => !k.startsWith(`${uidToDelete}::`)),
    )
    this.writeJson(
      KEYS.trophies,
      this.readJson<WorldTrophy[]>(KEYS.trophies, []).filter((t) => !removedWorldIds.has(t.world_id)),
    )
    this.writeJson(
      KEYS.blueprintBuys,
      this.readJson<string[]>(KEYS.blueprintBuys, []).filter((k) => !k.startsWith(`${uidToDelete}::`)),
    )
    const seasonMap = this.readJson<Record<string, SeasonProgress>>(KEYS.seasonProgress, {})
    delete seasonMap[uidToDelete]
    this.writeJson(KEYS.seasonProgress, seasonMap)
    this.clearLocalDraft()
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    this.writeJson(KEYS.users, users.filter((u) => u.id !== uidToDelete))
    await this.signOut()
    return { deleted: true, worldsRemoved: removed }
  }

  /* ==================== WALLET, TOP-UP & UTILITY PACKS ==================== */

  async listTopUpPackages(): Promise<TopUpPackage[]> {
    return TOPUP_PACKAGES
  }

  async createTopUpCheckout(packageId: string): Promise<TopUpOrder> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนเติมเงิน')
    const pkg = TOPUP_PACKAGES.find((p) => p.id === packageId)
    if (!pkg) throw new Error('ไม่พบแพ็กเกจนี้')

    const isFirst = !session.profile.first_topup_claimed
    const totalGems = computePackageGems(pkg, isFirst)
    const now = new Date().toISOString()
    const order: TopUpOrder = {
      id: uid('ord'),
      user_id: session.userId,
      package_id: pkg.id,
      provider: 'local_sim',
      amount_thb_satang: pkg.priceThbSatang,
      gems_expected: pkg.gemsAmount + pkg.bonusGems,
      gems_credited: totalGems,
      status: 'paid',
      created_at: now,
      paid_at: now,
    }
    const orders = this.readJson<TopUpOrder[]>(KEYS.orders, [])
    orders.unshift(order)
    this.writeJson(KEYS.orders, orders)

    const nextGems = (session.profile.gems ?? 0) + totalGems
    this.persistProfile({
      ...session.profile,
      gems: nextGems,
      first_topup_claimed: true,
    })
    this.appendLedger(session.userId, 'gems', totalGems, nextGems, 'topup_paid', order.id)
    return order
  }

  async listTopUpOrders(): Promise<TopUpOrder[]> {
    const session = await this.getSession()
    if (!session) return []
    return this.readJson<TopUpOrder[]>(KEYS.orders, []).filter((o) => o.user_id === session.userId)
  }

  async listWalletLedger(limit = 50): Promise<WalletLedgerEntry[]> {
    const session = await this.getSession()
    if (!session) return []
    return this.readJson<Array<WalletLedgerEntry & { user_id: string }>>(KEYS.ledger, [])
      .filter((e) => e.user_id === session.userId)
      .slice(0, limit)
  }

  async purchaseUtilityPack(packKey: string): Promise<{ gems: number; ai_credits: number; max_world_slots: number }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const pack = UTILITY_PACKS.find((p) => p.key === packKey)
    if (!pack) throw new Error('ไม่พบแพ็กเกจนี้')
    const curGems = session.profile.gems ?? 0
    if (curGems < pack.costGems) throw new Error('Not enough Astral Gems')
    const curSlots = session.profile.max_world_slots ?? 2
    if (pack.grantsWorldSlots && curSlots + pack.grantsWorldSlots > 20) {
      throw new Error('Maximum world slot limit reached (20)')
    }
    const nextGems = curGems - pack.costGems
    const nextAi = (session.profile.ai_credits ?? 0) + (pack.grantsAiCredits ?? 0)
    const nextSlots = curSlots + (pack.grantsWorldSlots ?? 0)
    this.persistProfile({
      ...session.profile,
      gems: nextGems,
      ai_credits: nextAi,
      max_world_slots: nextSlots,
    })
    this.appendLedger(session.userId, 'gems', -pack.costGems, nextGems, 'utility_pack', packKey)
    if (pack.grantsAiCredits) {
      this.appendLedger(session.userId, 'ai_credits', pack.grantsAiCredits, nextAi, 'utility_pack', packKey)
    }
    return { gems: nextGems, ai_credits: nextAi, max_world_slots: nextSlots }
  }

  async redeemPromoCode(
    code: string,
  ): Promise<{ gemsAwarded: number; stardustAwarded: number; aiCreditsAwarded: number; message: string }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const clean = code.trim().toUpperCase()
    const PROMOS: Record<string, { gems: number; stardust: number; ai: number }> = {
      SKYLAUNCH: { gems: 20, stardust: 100, ai: 10 },
      CLOUDGIFT: { gems: 15, stardust: 50, ai: 5 },
    }
    const reward = PROMOS[clean]
    if (!reward) throw new Error('Promo code not found or inactive')
    const claims = this.readJson<string[]>(KEYS.redeems, [])
    const key = `${session.userId}::${clean}`
    if (claims.includes(key)) throw new Error('Promo code already redeemed')
    claims.push(key)
    this.writeJson(KEYS.redeems, claims)

    const nextGems = (session.profile.gems ?? 0) + reward.gems
    const nextSd = session.profile.stardust + reward.stardust
    const nextAi = (session.profile.ai_credits ?? 0) + reward.ai
    this.persistProfile({ ...session.profile, gems: nextGems, stardust: nextSd, ai_credits: nextAi })
    if (reward.gems) this.appendLedger(session.userId, 'gems', reward.gems, nextGems, 'promo_code', clean)
    if (reward.stardust) this.appendLedger(session.userId, 'stardust', reward.stardust, nextSd, 'promo_code', clean)
    if (reward.ai) this.appendLedger(session.userId, 'ai_credits', reward.ai, nextAi, 'promo_code', clean)
    return {
      gemsAwarded: reward.gems,
      stardustAwarded: reward.stardust,
      aiCreditsAwarded: reward.ai,
      message: `Redeemed ${clean}`,
    }
  }

  /* ==================== ISLAND TROPHIES & SKY SEASON PASS ==================== */

  async listWorldTrophies(worldId: string): Promise<WorldTrophy[]> {
    return this.readJson<WorldTrophy[]>(KEYS.trophies, []).filter((t) => t.world_id === worldId)
  }

  async getActiveSeason(): Promise<{ season: SeasonInfo; progress: SeasonProgress } | null> {
    const session = await this.getSession()
    if (!session) {
      return {
        season: ACTIVE_SEASON_DEFAULT,
        progress: {
          season_id: ACTIVE_SEASON_DEFAULT.id,
          xp: 0,
          has_premium: false,
          claimed_free_levels: [],
          claimed_premium_levels: [],
        },
      }
    }
    const map = this.readJson<Record<string, SeasonProgress>>(KEYS.seasonProgress, {})
    const progress = map[session.userId] ?? {
      season_id: ACTIVE_SEASON_DEFAULT.id,
      xp: 120, // Give new local demo users starter XP so Level 1 is inspectable immediately
      has_premium: false,
      claimed_free_levels: [],
      claimed_premium_levels: [],
    }
    return { season: ACTIVE_SEASON_DEFAULT, progress }
  }

  async unlockSeasonPass(seasonId: string): Promise<{ gems: number; has_premium: boolean }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const curGems = session.profile.gems ?? 0
    if (curGems < ACTIVE_SEASON_DEFAULT.pass_cost_gems) throw new Error('Not enough Astral Gems')
    const map = this.readJson<Record<string, SeasonProgress>>(KEYS.seasonProgress, {})
    const cur = map[session.userId] ?? {
      season_id: seasonId,
      xp: 120,
      has_premium: false,
      claimed_free_levels: [],
      claimed_premium_levels: [],
    }
    if (cur.has_premium) throw new Error('Season Pass already unlocked')
    cur.has_premium = true
    map[session.userId] = cur
    this.writeJson(KEYS.seasonProgress, map)

    const nextGems = curGems - ACTIVE_SEASON_DEFAULT.pass_cost_gems
    this.persistProfile({ ...session.profile, gems: nextGems })
    this.appendLedger(session.userId, 'gems', -ACTIVE_SEASON_DEFAULT.pass_cost_gems, nextGems, 'season_pass', seasonId)
    return { gems: nextGems, has_premium: true }
  }

  async claimSeasonReward(
    seasonId: string,
    level: number,
    track: 'free' | 'premium',
  ): Promise<{ ok: boolean; stardust: number; unlocked_items: string[]; ai_credits: number }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
    const tier = ACTIVE_SEASON_DEFAULT.tiers.find((t) => t.level === level)
    if (!tier) throw new Error('Season level not found')

    const map = this.readJson<Record<string, SeasonProgress>>(KEYS.seasonProgress, {})
    const cur = map[session.userId] ?? {
      season_id: seasonId,
      xp: 120,
      has_premium: false,
      claimed_free_levels: [],
      claimed_premium_levels: [],
    }
    if (cur.xp < tier.xpRequired) throw new Error('Not enough Season XP')

    let addSd = 0
    let addAi = 0
    let addItem: string | undefined
    if (track === 'free') {
      if (cur.claimed_free_levels.includes(level)) throw new Error('Reward already claimed')
      cur.claimed_free_levels = [...cur.claimed_free_levels, level]
      addSd = tier.freeRewardStardust ?? 0
    } else {
      if (!cur.has_premium) throw new Error('Premium Season Pass required')
      if (cur.claimed_premium_levels.includes(level)) throw new Error('Reward already claimed')
      cur.claimed_premium_levels = [...cur.claimed_premium_levels, level]
      addSd = tier.premiumRewardStardust ?? 0
      addAi = tier.premiumRewardAiCredits ?? 0
      addItem = tier.premiumRewardItemKey
    }
    map[session.userId] = cur
    this.writeJson(KEYS.seasonProgress, map)

    const nextSd = session.profile.stardust + addSd
    const nextAi = (session.profile.ai_credits ?? 0) + addAi
    const nextUnlocked =
      addItem && !session.profile.unlocked_items.includes(addItem)
        ? [...session.profile.unlocked_items, addItem]
        : session.profile.unlocked_items
    this.persistProfile({ ...session.profile, stardust: nextSd, ai_credits: nextAi, unlocked_items: nextUnlocked })
    if (addSd) this.appendLedger(session.userId, 'stardust', addSd, nextSd, 'season_reward', `${seasonId}:${track}:${level}`)
    if (addAi) this.appendLedger(session.userId, 'ai_credits', addAi, nextAi, 'season_reward', `${seasonId}:${track}:${level}`)
    return { ok: true, stardust: nextSd, unlocked_items: nextUnlocked, ai_credits: nextAi }
  }

  /* ==================== CREATOR BLUEPRINT MARKETPLACE ==================== */

  private ensureSeedBlueprints(): BlueprintItem[] {
    const existing = this.readJson<BlueprintItem[]>(KEYS.blueprints, [])
    if (existing.length > 0) return existing
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const seeded: BlueprintItem[] = worlds.slice(0, 3).map((w, idx) => ({
      id: `bp_seed_${idx + 1}`,
      creator_id: w.owner_id,
      creator_username: w.owner_username,
      source_world_id: w.id,
      title: `${w.title} Blueprint`,
      description: `แบบแปลนสำเร็จรูปจาก @${w.owner_username} พร้อมโครงสร้างปราสาทและของตกแต่งแต่งต่อได้ทันที`,
      kind: 'island',
      snapshot: w.snapshot,
      price_gems: 20 + idx * 15,
      sales_count: 14 - idx * 3,
      is_published: true,
      created_at: w.created_at,
    }))
    this.writeJson(KEYS.blueprints, seeded)
    return seeded
  }

  async listBlueprints(): Promise<BlueprintItem[]> {
    const session = await this.getSession()
    const list = this.ensureSeedBlueprints()
    const buys = this.readJson<string[]>(KEYS.blueprintBuys, [])
    return list.map((bp) => ({
      ...bp,
      owned: Boolean(session && (bp.creator_id === session.userId || buys.includes(`${session.userId}::${bp.id}`))),
    }))
  }

  async publishBlueprint(input: PublishBlueprintInput): Promise<BlueprintItem> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนลงขายแบบแปลน')
    const title = input.title.trim()
    if (title.length < 3 || title.length > 60) {
      throw new Error('ชื่อแบบแปลนต้องมี 3–60 ตัวอักษร')
    }
    const description = input.description.trim().slice(0, 240)
    const rawPrice = Number(input.priceGems)
    if (!Number.isFinite(rawPrice)) throw new Error('ราคาแบบแปลนไม่ถูกต้อง')
    const check = validateSnapshot(input.snapshot, [], { unlockedItems: session.profile.unlocked_items })
    if (!check.ok) throw new Error(check.errors[0])
    const price = Math.max(5, Math.min(2000, Math.round(rawPrice)))
    const list = this.ensureSeedBlueprints()
    const bp: BlueprintItem = {
      id: uid('bp'),
      creator_id: session.userId,
      creator_username: session.profile.username,
      source_world_id: input.sourceWorldId ?? null,
      title,
      description,
      kind: input.kind,
      snapshot: JSON.parse(JSON.stringify(input.snapshot)) as WorldSnapshot,
      price_gems: price,
      sales_count: 0,
      is_published: true,
      owned: true,
      created_at: new Date().toISOString(),
    }
    list.unshift(bp)
    this.writeJson(KEYS.blueprints, list)
    return bp
  }

  async purchaseBlueprint(blueprintId: string, expectedPriceGems?: number): Promise<{ blueprint: BlueprintItem; gems: number }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนซื้อแบบแปลน')
    const list = this.ensureSeedBlueprints()
    const bp = list.find((b) => b.id === blueprintId)
    if (!bp) throw new Error('Blueprint not found')
    if (bp.creator_id === session.userId) throw new Error('Cannot purchase your own blueprint')
    if (expectedPriceGems !== undefined && Number.isFinite(expectedPriceGems) && bp.price_gems !== Math.round(expectedPriceGems)) {
      throw new Error('Blueprint price has changed')
    }

    const buys = this.readJson<string[]>(KEYS.blueprintBuys, [])
    const buyKey = `${session.userId}::${bp.id}`
    if (buys.includes(buyKey)) throw new Error('Blueprint already purchased')

    const curGems = session.profile.gems ?? 0
    if (curGems < bp.price_gems) throw new Error('Not enough Astral Gems')

    const { creatorShare } = computeBlueprintRevenueSplit(bp.price_gems)
    const nextGems = curGems - bp.price_gems
    this.persistProfile({ ...session.profile, gems: nextGems })
    this.appendLedger(session.userId, 'gems', -bp.price_gems, nextGems, 'blueprint_buy', bp.id)

    // Credit creator 70% share if creator exists in local users
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    const creator = users.find((u) => u.id === bp.creator_id)
    if (creator && creatorShare > 0) {
      creator.profile = this.normalizeProfile(creator.profile)
      creator.profile.gems = (creator.profile.gems ?? 0) + creatorShare
      creator.profile.creator_credits = (creator.profile.creator_credits ?? 0) + creatorShare
      this.writeJson(KEYS.users, users)
      this.appendLedger(creator.id, 'gems', creatorShare, creator.profile.gems, 'blueprint_sale', bp.id)
    }

    bp.sales_count += 1
    buys.push(buyKey)
    this.writeJson(KEYS.blueprints, list)
    this.writeJson(KEYS.blueprintBuys, buys)
    return { blueprint: { ...bp, owned: true }, gems: nextGems }
  }
}
