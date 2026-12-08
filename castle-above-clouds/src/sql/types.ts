export type WeatherPreset = 'moonlit' | 'dawn' | 'sunset' | 'storm' | 'aurora' | 'snow' | 'eclipse'

export type BuildingType =
  | 'keep'
  | 'tower'
  | 'hall'
  | 'cottage'
  | 'house'
  | 'barn'
  | 'stall'
  | 'observatory'
  | 'windmill'
  | 'gatehouse'
  | 'wall'
  | 'cathedral'
  | 'clock_tower'
  | 'wizard_tower'
  | 'library'
  | 'tavern'
  | 'blacksmith'
  | 'greenhouse'
  | 'pagoda'
  | 'pavilion'
  | 'lighthouse'
  | 'dock'
  | 'bastion'

export type DecorationKind =
  | 'waterfall'
  | 'sakura_tree'
  | 'glow_tree'
  | 'crystal_cluster'
  | 'flower_garden'
  | 'pine_tree'
  | 'willow_tree'
  | 'autumn_tree'
  | 'bamboo_grove'
  | 'giant_mushroom'
  | 'cherry_pond'
  | 'hedge_maze'
  | 'rock_arch'
  | 'banner_pole'
  | 'torch_brazier'
  | 'arch_gate'
  | 'statue'
  | 'magic_fountain'
  | 'bridge_arch'
  | 'stone_path'
  | 'well'
  | 'campfire'
  | 'portal_gate'
  | 'torii_gate'
  | 'clock_sundial'
  | 'cart_wagon'
  | 'bench_lamp'
  | 'airship'
  | 'hot_air_balloon'
  | 'birds'
  | 'fireflies'
  | 'butterflies'
  | 'sky_lanterns'
  | 'cloud_manta'
  | 'sky_dragon'
  | 'sky_beacon'
  | 'rune_ring'
  | 'floating_obelisk'
  | 'sky_phoenix'
  | 'astral_whale'
  | 'star_orrery'

export type IslandBiome = 'meadow' | 'crystal' | 'sakura' | 'obsidian' | 'glacier'

export type TemplateId = 'starter_keep' | 'classic_clouds' | 'blank_isle'

export type MappedTable = 'islands' | 'buildings' | 'decorations' | 'residents' | 'lanterns' | 'routes'

export interface IslandRow {
  id: number
  name: string
  altitude: number
  district: string
  radius: number
  x: number | null
  z: number | null
  seed: number
}

export interface BuildingRow {
  id: number
  island_id: number
  name: string
  type: string
  roof_color: string
  occupied: number
  x: number | null
  z: number | null
  rot_y: number
  scale: number
}

export interface DecorationRow {
  id: number
  island_id: number
  kind: string
  color: string
  x: number | null
  z: number | null
  y_offset: number
  rot_y: number
  scale: number
}

export interface ResidentRow {
  id: number
  building_id: number
  name: string
  occupation: string
  age: number
}

export interface LanternRow {
  id: number
  building_id: number | null
  island_id: number | null
  brightness: number
  active: number
  color: string
  x: number | null
  z: number | null
}

export interface RouteRow {
  id: number
  from_island_id: number
  to_island_id: number
  route_type: string
}

export interface ActionLogRow {
  seq: number
  ts: number
  source: 'ui' | 'sql' | 'seed' | 'wand' | 'trigger'
  summary: string
  sql_text: string
}

export type TriggerEventType =
  | 'on_visit'
  | 'on_lantern_click'
  | 'on_weather_change'
  | 'on_timer_15s'
  | 'on_guest_lantern'

export interface WorldTriggerRow {
  id: number
  name: string
  event_type: TriggerEventType
  condition_json: string
  sql_action: string
  enabled: number
  cooldown_sec: number
}

export interface WorldPinRow {
  id: number
  building_id: number
  label: string
  url: string
  icon: string
}

export interface WorldMeta {
  title: string
  weather: WeatherPreset
  template: TemplateId
  description: string
  biome?: IslandBiome
  attribution?: string
}

export interface WorldSnapshot {
  replayBase?: Omit<WorldSnapshot, 'replayBase'>
  meta: WorldMeta
  islands: IslandRow[]
  buildings: BuildingRow[]
  decorations: DecorationRow[]
  residents: ResidentRow[]
  lanterns: LanternRow[]
  routes: RouteRow[]
  triggers?: WorldTriggerRow[]
  pins?: WorldPinRow[]
}

export interface WorldStats {
  islands: number
  buildings: number
  decorations: number
  residents: number
  lanterns: number
  routes: number
  triggers?: number
  maxAltitude: number
}

export type GuestLanternTier = 'standard' | 'golden' | 'fireworks' | 'dragon'

export interface GuestLantern {
  id: string
  world_id: string
  author_name: string
  author_user_id?: string | null
  message: string
  color: string
  tier?: GuestLanternTier
  gems_spent?: number
  creator_reward_stardust?: number
  orbit_angle: number
  orbit_height: number
  created_at: string
}

export interface Profile {
  id: string
  username: string
  display_name: string
  avatar_url?: string | null
  stardust: number
  gems?: number
  ai_credits?: number
  max_world_slots?: number
  first_topup_claimed?: boolean
  creator_credits?: number
  creator_stardust_earned?: number
  gem_debt?: number
  account_frozen?: boolean
  unlocked_items: string[]
  badges: string[]
  is_admin: boolean
  created_at: string
}

export interface GiftIslandMeta {
  recipientName: string
  occasion: 'birthday' | 'anniversary' | 'celebration' | 'thankyou' | 'custom'
  note?: string
}

export interface WorldTrophy {
  id: string
  world_id: string
  challenge_id?: string | null
  rank: number
  title: string
  awarded_at: string
}

export interface PublishedWorld {
  id: string
  owner_id: string
  owner_username: string
  owner_display_name: string
  slug: string
  title: string
  weather: WeatherPreset
  snapshot: WorldSnapshot
  action_log: ActionLogRow[]
  stats: WorldStats
  thumbnail_url?: string | null
  thumbnail_data_url?: string | null
  is_public: boolean
  is_featured_event?: boolean
  gift_meta?: GiftIslandMeta | null
  trophies?: WorldTrophy[]
  visit_count: number
  elo_rating: number
  crown_rank?: number | null
  created_at: string
  updated_at: string
}

/* ==================== PHASE 2 COMPETITION & ECONOMY ==================== */

export type ChallengeStatus = 'upcoming' | 'active' | 'voting' | 'completed'

export interface ChallengeBudget {
  maxIslands: number
  maxBuildings: number
  maxDecorations: number
  maxLanterns: number
}

export interface Challenge {
  id: string
  slug: string
  title: string
  thai_title: string
  theme_prompt: string
  recommended_weather: WeatherPreset
  budget: ChallengeBudget
  status: ChallengeStatus
  starts_at: string
  ends_at: string
  winner_world_id?: string | null
  winner_title?: string | null
  winner_username?: string | null
  created_at: string
}

export interface ChallengeEntry {
  id: string
  challenge_id: string
  world_id: string
  owner_id: string
  world: PublishedWorld
  elo_rating: number
  wins: number
  losses: number
  matches: number
  rank?: number
  submitted_at: string
}

export interface DuelMatchup {
  challenge: Challenge
  entryA: ChallengeEntry
  entryB: ChallengeEntry
}

export interface DuelVoteResult {
  winnerEntryId: string
  loserEntryId: string
  winnerTitle: string
  loserTitle: string
  winnerUsername: string
  loserUsername: string
  winnerEloBefore: number
  winnerEloAfter: number
  loserEloBefore: number
  loserEloAfter: number
  winnerAltitudeAfter: number
  stardustAwarded: number
  newStardustBalance: number
  dailyStardustEarned: number
}

export interface CosmeticItem {
  key: string // e.g. 'decor:sky_dragon', 'weather:eclipse', 'roof:crystal', 'biome:crystal'
  category: 'decoration' | 'weather' | 'roof' | 'biome'
  kind: string
  label: string
  thaiLabel: string
  cost: number
  currency?: 'stardust' | 'gems'
  rarity: 'rare' | 'legendary' | 'mythic'
  description: string
  previewColor: string
}

export interface SkyNode {
  world: PublishedWorld
  rank: number
  elo: number
  skyAltitude: number
  tier: 'crown' | 'upper' | 'cloud'
  skyX: number
  skyY: number
  skyZ: number
}

/* ==================== PHASE 3 LIVE SOCIAL MAGIC ==================== */

export type SkyBridgeType = 'timber' | 'lantern_chain' | 'sky_ferry'
export type SkyBridgeStatus = 'pending' | 'accepted' | 'rejected'

export interface SkyBridge {
  id: string
  from_world_id: string
  to_world_id: string
  from_slug: string
  to_slug: string
  from_title: string
  to_title: string
  requester_id: string
  bridge_type: SkyBridgeType
  status: SkyBridgeStatus
  created_at: string
}

export interface SkyGuildMember {
  world_id: string
  world_slug: string
  world_title: string
  owner_id: string
  owner_username: string
  role: 'leader' | 'member'
  joined_at: string
}

export interface SkyGuild {
  id: string
  slug: string
  name: string
  emblem: string
  crest_color: string
  owner_id: string
  member_world_ids: string[]
  members: SkyGuildMember[]
  created_at: string
}

export type BlitzPhase = 'lobby' | 'building' | 'touring' | 'results'

export interface BlitzTheme {
  id: string
  title: string
  thaiTitle: string
  prompt: string
  recommendedWeather: WeatherPreset
}

export interface BlitzPlayer {
  id: string
  name: string
  isBot: boolean
  isHost: boolean
  botStyle?: 'aurora' | 'fortress' | 'sakura'
  snapshot: WorldSnapshot
  revision: number
  buildingCount: number
  decorationCount: number
  votes: number
  lastEmote?: { icon: string; ts: number } | null
}

export interface BlitzRoomState {
  roomCode: string
  transportMode: 'supabase' | 'local_broadcast'
  phase: BlitzPhase
  theme: BlitzTheme
  durationSec: number
  remainingSec: number
  tourIndex: number
  tourRemainingSec: number
  botsEnabled: boolean
  players: BlitzPlayer[]
  myVotes: Record<string, number> // targetPlayerId -> stars (1..3)
  rewardClaimed?: boolean
  stardustAwarded?: number
}

export interface MagicSpellResult {
  ok: boolean
  sql: string
  explanation: string
  summary: string
  tier: 'local' | 'gemini'
  statementsCount: number
  warning?: string
  error?: string
}

export type SqlParam = string | number | null

export interface StatementResult {
  sql: string
  columns: string[]
  rows: (string | number | null)[][]
  truncated?: boolean
  changes?: number
  write?: boolean
}

export interface RunResult {
  ok: boolean
  results: StatementResult[]
  error?: string
  inTransaction: boolean
  ms: number
}

export interface QueryResult {
  ok: boolean
  columns: string[]
  rows: (string | number | null)[][]
  error?: string
}

export interface TableColumnInfo {
  name: string
  type: string
  notNull: boolean
  pk: boolean
  fk?: { table: string; to: string }
}

export interface TableSchemaInfo {
  name: MappedTable
  rowCount: number
  columns: TableColumnInfo[]
}

export interface EntitySelection {
  table: MappedTable
  id: number
}

export type PlacementCategory = 'building' | 'decoration' | 'lantern'

export interface PlacementSpec {
  category: PlacementCategory
  kind: string
  label: string
  thaiLabel: string
  defaultColor: string
  defaultScale: number
  edgeSnap?: boolean
  airborne?: boolean
  lockedKey?: string
}

/* ==================== PHASE 4: PRODUCTION, WALLET, VALUE & MARKETPLACE ==================== */

export type ContentReportTarget = 'world' | 'lantern' | 'guild' | 'blueprint'
export type ContentReportStatus = 'open' | 'resolved' | 'dismissed'

export interface ContentReport {
  id: string
  reporter_id: string
  target_type: ContentReportTarget
  target_id: string
  reason: string
  status: ContentReportStatus
  resolution_note?: string | null
  created_at: string
  resolved_at?: string | null
}

export interface TopUpPackage {
  id: string
  label: string
  thaiLabel: string
  priceThb: number
  priceThbSatang: number
  gemsAmount: number
  bonusGems: number
  firstTopUpBonusGems: number
  badge?: string
}

export interface TopUpOrder {
  id: string
  user_id: string
  package_id: string
  provider: 'stripe' | 'local_sim'
  amount_thb_satang: number
  gems_expected: number
  gems_credited: number
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'refunded'
  checkout_url?: string | null
  created_at: string
  paid_at?: string | null
}

export type WalletCurrency = 'stardust' | 'gems' | 'ai_credits'

export interface WalletLedgerEntry {
  id: string | number
  currency: WalletCurrency
  delta: number
  balance_after: number
  reason: string
  ref_id?: string | null
  created_at: string
}

export interface UtilityPack {
  key: string
  label: string
  thaiLabel: string
  description: string
  costGems: number
  grantsAiCredits?: number
  grantsWorldSlots?: number
}

export interface SeasonRewardTier {
  level: number
  xpRequired: number
  freeRewardLabel: string
  freeRewardStardust?: number
  premiumRewardLabel: string
  premiumRewardItemKey?: string
  premiumRewardStardust?: number
  premiumRewardAiCredits?: number
}

export interface SeasonInfo {
  id: string
  slug: string
  title: string
  thai_title: string
  pass_cost_gems: number
  starts_at: string
  ends_at: string
  is_active: boolean
  tiers: SeasonRewardTier[]
}

export interface SeasonProgress {
  season_id: string
  xp: number
  has_premium: boolean
  claimed_free_levels: number[]
  claimed_premium_levels: number[]
}

export interface BlueprintItem {
  id: string
  creator_id: string
  creator_username: string
  source_world_id?: string | null
  title: string
  description: string
  kind: 'island' | 'triggers'
  snapshot: WorldSnapshot | null
  building_count?: number
  decoration_count?: number
  price_gems: number
  sales_count: number
  is_published: boolean
  owned?: boolean
  created_at: string
}

export interface ServerBlitzMatch {
  id: string
  room_code: string
  host_id: string
  theme_id: string
  phase: BlitzPhase
  duration_sec: number
  created_at: string
}
