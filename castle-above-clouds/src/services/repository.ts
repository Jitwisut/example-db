import type {
  ActionLogRow,
  BlueprintItem,
  Challenge,
  ChallengeBudget,
  ChallengeEntry,
  ChallengeStatus,
  ContentReport,
  ContentReportStatus,
  ContentReportTarget,
  DuelMatchup,
  DuelVoteResult,
  GiftIslandMeta,
  GuestLantern,
  GuestLanternTier,
  Profile,
  PublishedWorld,
  SeasonInfo,
  SeasonProgress,
  ServerBlitzMatch,
  SkyBridge,
  SkyBridgeType,
  SkyGuild,
  TopUpOrder,
  TopUpPackage,
  WalletLedgerEntry,
  WeatherPreset,
  WorldSnapshot,
  WorldTrophy,
} from '../sql/types'

export interface AuthSession {
  userId: string
  email: string
  profile: Profile
}

export interface SaveWorldInput {
  worldId?: string
  slug: string
  title: string
  snapshot: WorldSnapshot
  actionLog: ActionLogRow[]
  thumbnailDataUrl?: string | null
  isPublic: boolean
  giftMeta?: GiftIslandMeta | null
}

export interface ReleaseLanternInput {
  authorName: string
  message: string
  color: string
  tier?: GuestLanternTier
}

export interface PublishBlueprintInput {
  title: string
  description: string
  kind: 'island' | 'triggers'
  sourceWorldId?: string | null
  snapshot: WorldSnapshot
  priceGems: number
}

export interface CreateChallengeInput {
  slug: string
  title: string
  thai_title: string
  theme_prompt: string
  recommended_weather: WeatherPreset
  budget: ChallengeBudget
  durationDays: number
}

export interface CreateSkyGuildInput {
  name: string
  emblem: string
  crestColor: string
  worldId: string
}

export interface DraftBundle {
  snapshot: WorldSnapshot
  actionLog: ActionLogRow[]
  savedAt: number
}

export function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

export function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24)
}

export function validateLanternInput(input: ReleaseLanternInput): string | null {
  const name = input.authorName.trim()
  const msg = input.message.trim()
  if (name.length < 1 || name.length > 32) return 'กรุณาใส่ชื่อผู้ส่ง (1–32 ตัวอักษร)'
  if (msg.length < 1 || msg.length > 140) return 'กรุณาเขียนข้อความอวยพร (1–140 ตัวอักษร)'
  return null
}

export interface CloudRepository {
  readonly mode: 'supabase' | 'local'

  // Auth
  getSession(): Promise<AuthSession | null>
  getAccessToken?(): Promise<string | null>
  onAuthChange(cb: (session: AuthSession | null) => void): () => void
  signInWithGoogle(): Promise<AuthSession | null>
  signInWithEmail(email: string, password: string): Promise<AuthSession>
  signUpWithEmail(email: string, password: string, username: string, displayName: string): Promise<AuthSession>
  signOut(): Promise<void>

  // Draft (guest auto-save in browser)
  saveLocalDraft(snapshot: WorldSnapshot, actionLog: ActionLogRow[]): void
  loadLocalDraft(): DraftBundle | null
  clearLocalDraft(): void

  // Worlds
  saveWorld(input: SaveWorldInput): Promise<PublishedWorld>
  getMyWorlds(): Promise<PublishedWorld[]>
  getWorldBySlug(slug: string): Promise<PublishedWorld | null>
  getWorldByUsername(username: string): Promise<PublishedWorld | null>
  listPublicWorlds(sort?: 'recent' | 'popular' | 'elo'): Promise<PublishedWorld[]>
  incrementVisit(worldId: string): Promise<void>

  // Guest Lanterns
  listGuestLanterns(worldId: string): Promise<GuestLantern[]>
  releaseGuestLantern(worldId: string, input: ReleaseLanternInput): Promise<GuestLantern>
  deleteGuestLantern(worldId: string, lanternId: string): Promise<void>

  // Phase 2: Shared Sky, Weekly Build-Off, Blind 1v1 Duel, Stardust Shop & Admin
  listSharedSkyWorlds(limit?: number): Promise<PublishedWorld[]>
  listChallenges(): Promise<Challenge[]>
  getActiveChallenge(): Promise<Challenge | null>
  listChallengeEntries(challengeId: string): Promise<ChallengeEntry[]>
  submitChallengeEntry(challengeId: string, worldId: string): Promise<{ entry: ChallengeEntry; stardustAwarded: number }>
  getNextDuelMatchup(challengeId: string, recentPairKeys?: string[]): Promise<DuelMatchup | null>
  castDuelVote(challengeId: string, winnerEntryId: string, loserEntryId: string): Promise<DuelVoteResult>
  unlockCosmetic(itemKey: string): Promise<{ stardust: number; gems?: number; unlocked_items: string[] }>

  // Admin
  createChallenge(input: CreateChallengeInput): Promise<Challenge>
  updateChallengeStatus(challengeId: string, status: ChallengeStatus): Promise<Challenge>
  finalizeChallenge(challengeId: string): Promise<{ challenge: Challenge; top3: ChallengeEntry[] }>
  toggleWorldVisibility(worldId: string, isPublic: boolean): Promise<PublishedWorld>
  listAllWorldsForAdmin?(): Promise<PublishedWorld[]>
  toggleDevAdmin?(): Promise<AuthSession | null>

  // Phase 3: Sky Bridges, Sky Guilds & Sky Blitz Rewards
  listSkyBridges(): Promise<SkyBridge[]>
  requestSkyBridge(fromWorldId: string, toWorldId: string, bridgeType: SkyBridgeType): Promise<SkyBridge>
  respondSkyBridge(bridgeId: string, accept: boolean): Promise<SkyBridge>
  removeSkyBridge(bridgeId: string): Promise<void>
  listSkyGuilds(): Promise<SkyGuild[]>
  createSkyGuild(input: CreateSkyGuildInput): Promise<SkyGuild>
  joinSkyGuild(guildId: string, worldId: string): Promise<SkyGuild>
  leaveSkyGuild(guildId: string, worldId: string): Promise<void>
  awardBlitzReward(placement: number, participants: number, matchId?: string): Promise<{ stardustAwarded: number; newBalance: number }>
  getRealtimeClient?(): unknown

  // Production Trust, Moderation & PDPA (Phase 1)
  listPublicWorldSummaries?(sort?: 'recent' | 'popular' | 'elo', limit?: number): Promise<PublishedWorld[]>
  reportContent(targetType: ContentReportTarget, targetId: string, reason: string): Promise<ContentReport>
  listContentReports(): Promise<ContentReport[]>
  resolveContentReport(reportId: string, status: Exclude<ContentReportStatus, 'open'>, note?: string): Promise<void>
  deleteMyAccountData(): Promise<{ deleted: boolean; worldsRemoved: number }>

  // Wallet, Top-Up & Utility Packs (Phase 2)
  listTopUpPackages(): Promise<TopUpPackage[]>
  createTopUpCheckout(packageId: string): Promise<TopUpOrder>
  listTopUpOrders(): Promise<TopUpOrder[]>
  listWalletLedger(limit?: number): Promise<WalletLedgerEntry[]>
  purchaseUtilityPack(packKey: string): Promise<{ gems: number; ai_credits: number; max_world_slots: number }>
  redeemPromoCode(code: string): Promise<{ gemsAwarded: number; stardustAwarded: number; aiCreditsAwarded: number; message: string }>

  // Island Value: Paid Lanterns, Legacy Trophies & Sky Season Pass (Phase 3)
  listWorldTrophies(worldId: string): Promise<WorldTrophy[]>
  getActiveSeason(): Promise<{ season: SeasonInfo; progress: SeasonProgress } | null>
  unlockSeasonPass(seasonId: string): Promise<{ gems: number; has_premium: boolean }>
  claimSeasonReward(seasonId: string, level: number, track: 'free' | 'premium'): Promise<{ ok: boolean; stardust: number; unlocked_items: string[]; ai_credits: number }>

  // Creator Blueprint Marketplace & Server-Authoritative Blitz (Phase 4)
  listBlueprints(): Promise<BlueprintItem[]>
  publishBlueprint(input: PublishBlueprintInput): Promise<BlueprintItem>
  purchaseBlueprint(blueprintId: string, expectedPriceGems?: number): Promise<{ blueprint: BlueprintItem; gems: number }>
  createServerBlitzMatch?(roomCode: string, themeId: string, durationSec: number): Promise<ServerBlitzMatch | null>
  joinServerBlitzMatch?(roomCode: string): Promise<ServerBlitzMatch | null>
  advanceServerBlitzPhase?(matchId: string, phase: 'building' | 'touring'): Promise<void>
  finalizeServerBlitzMatch?(matchId: string): Promise<void>
  submitServerBlitzVote?(matchId: string, targetUserId: string, stars: number): Promise<void>
}
