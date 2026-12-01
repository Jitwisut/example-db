import type {
  ActionLogRow,
  Challenge,
  ChallengeBudget,
  ChallengeEntry,
  ChallengeStatus,
  DuelMatchup,
  DuelVoteResult,
  GuestLantern,
  Profile,
  PublishedWorld,
  SkyBridge,
  SkyBridgeType,
  SkyGuild,
  WeatherPreset,
  WorldSnapshot,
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
}

export interface ReleaseLanternInput {
  authorName: string
  message: string
  color: string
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
  unlockCosmetic(itemKey: string): Promise<{ stardust: number; unlocked_items: string[] }>

  // Admin
  createChallenge(input: CreateChallengeInput): Promise<Challenge>
  updateChallengeStatus(challengeId: string, status: ChallengeStatus): Promise<Challenge>
  finalizeChallenge(challengeId: string): Promise<{ challenge: Challenge; top3: ChallengeEntry[] }>
  toggleWorldVisibility(worldId: string, isPublic: boolean): Promise<PublishedWorld>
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
  awardBlitzReward(placement: number, participants: number): Promise<{ stardustAwarded: number; newBalance: number }>
  getRealtimeClient?(): unknown
}
