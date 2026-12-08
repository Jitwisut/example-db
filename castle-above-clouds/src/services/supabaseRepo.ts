import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { ECONOMY, canPurchaseCosmetic } from '../domain/cosmetics'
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
  GiftIslandMeta,
  GuestLantern,
  Profile,
  PublishedWorld,
  SeasonInfo,
  SeasonProgress,
  ServerBlitzMatch,
  SkyBridge,
  SkyBridgeType,
  SkyGuild,
  SkyGuildMember,
  TopUpOrder,
  TopUpPackage,
  WalletLedgerEntry,
  WorldSnapshot,
  WorldTrophy,
} from '../sql/types'
import { validateChallengeEntry, validateSnapshot } from '../sql/validator'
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

const DRAFT_KEY = 'cac_supabase_draft_v1'

interface WorldRowWithProfile {
  id: string
  owner_id: string
  slug: string
  title: string
  weather: PublishedWorld['weather']
  snapshot: WorldSnapshot
  action_log: ActionLogRow[]
  stats: PublishedWorld['stats']
  thumbnail_url?: string | null
  thumbnail_data_url: string | null
  is_public: boolean
  is_featured_event?: boolean
  gift_meta?: GiftIslandMeta | null
  visit_count: number
  elo_rating?: number
  crown_rank?: number | null
  created_at: string
  updated_at: string
  profiles?: { username: string; display_name: string } | { username: string; display_name: string }[] | null
}

function mapWorldRow(row: WorldRowWithProfile): PublishedWorld {
  const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
  return {
    id: row.id,
    owner_id: row.owner_id,
    owner_username: prof?.username ?? 'architect',
    owner_display_name: prof?.display_name ?? 'Sky Architect',
    slug: row.slug,
    title: row.title,
    weather: row.weather,
    snapshot: row.snapshot,
    action_log: row.action_log ?? [],
    stats: row.stats,
    thumbnail_url: row.thumbnail_url ?? null,
    thumbnail_data_url: row.thumbnail_url ?? row.thumbnail_data_url,
    is_public: row.is_public,
    is_featured_event: Boolean(row.is_featured_event),
    gift_meta: row.gift_meta ?? null,
    visit_count: row.visit_count,
    elo_rating: row.elo_rating ?? 1200,
    crown_rank: row.crown_rank ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function normalizeProfileRow(raw: Record<string, unknown>): Profile {
  return {
    id: String(raw.id),
    username: String(raw.username),
    display_name: String(raw.display_name),
    avatar_url: (raw.avatar_url as string | null) ?? null,
    stardust: typeof raw.stardust === 'number' ? raw.stardust : ECONOMY.startingStardust,
    gems: typeof raw.gems === 'number' ? raw.gems : 0,
    ai_credits: typeof raw.ai_credits === 'number' ? raw.ai_credits : 0,
    max_world_slots: typeof raw.max_world_slots === 'number' ? raw.max_world_slots : 2,
    first_topup_claimed: Boolean(raw.first_topup_claimed),
    creator_credits: typeof raw.creator_credits === 'number' ? raw.creator_credits : 0,
    creator_stardust_earned: typeof raw.creator_stardust_earned === 'number' ? raw.creator_stardust_earned : 0,
    gem_debt: typeof raw.gem_debt === 'number' ? raw.gem_debt : 0,
    account_frozen: Boolean(raw.account_frozen),
    unlocked_items: Array.isArray(raw.unlocked_items) ? (raw.unlocked_items as string[]) : [],
    badges: Array.isArray(raw.badges) ? (raw.badges as string[]) : [],
    is_admin: Boolean(raw.is_admin),
    created_at: String(raw.created_at ?? new Date().toISOString()),
  }
}

function isValidDraftBundle(v: unknown): v is DraftBundle {
  if (!v || typeof v !== 'object') return false
  const obj = v as Record<string, unknown>
  const snap = obj.snapshot as Record<string, unknown> | undefined
  return Boolean(
    snap &&
      typeof snap === 'object' &&
      snap.meta &&
      typeof snap.meta === 'object' &&
      Array.isArray(snap.islands) &&
      Array.isArray(snap.buildings) &&
      Array.isArray(obj.actionLog),
  )
}

export class SupabaseRepository implements CloudRepository {
  readonly mode = 'supabase' as const
  private client: SupabaseClient
  private supabaseUrl: string
  private anonKey: string

  constructor(url: string, anonKey: string) {
    this.supabaseUrl = url.replace(/\/+$/, '')
    this.anonKey = anonKey
    this.client = createClient(url, anonKey)
  }

  private async fetchMyFullProfile(): Promise<Profile | null> {
    const { data, error } = await this.client.rpc('get_my_profile')
    if (!error) {
      return data ? normalizeProfileRow(data as Record<string, unknown>) : null
    }
    // Fallback for pre-011 databases where get_my_profile() is not yet installed
    if (error.code === 'PGRST202' || error.code === '42883') {
      const { data: userData } = await this.client.auth.getUser()
      const uid = userData.user?.id
      if (!uid) return null
      const { data: row, error: selErr } = await this.client.from('profiles').select('*').eq('id', uid).maybeSingle()
      if (selErr) throw new Error(selErr.message)
      return row ? normalizeProfileRow(row as Record<string, unknown>) : null
    }
    throw new Error(error.message)
  }

  private async ensureProfile(userId: string, email: string, metadata: { username?: string; full_name?: string } = {}): Promise<Profile> {
    const existing = await this.fetchMyFullProfile()
    if (existing) return existing

    const base = sanitizeUsername(metadata.username || email.split('@')[0] || 'architect') || 'architect'
    const displayName = String(metadata.full_name || email.split('@')[0] || 'Sky Architect').trim().slice(0, 40) || 'Sky Architect'
    const candidates = [
      (base.length >= 3 ? base : `${base}_${userId.slice(0, 4)}`).slice(0, 24),
      `${base.slice(0, 17)}_${userId.slice(0, 6)}`,
      `${base.slice(0, 15)}_${Math.random().toString(36).slice(2, 8)}`,
    ]

    let lastError: string | null = null
    for (const username of candidates) {
      const { error } = await this.client
        .from('profiles')
        .upsert(
          {
            id: userId,
            username,
            display_name: displayName,
            avatar_url: null,
          },
          { onConflict: 'id' },
        )
        .select('id')
        .single()
      if (!error) {
        const created = await this.fetchMyFullProfile()
        if (created) return created
      } else {
        lastError = error.message
        // Retry only on username unique-constraint collision (23505)
        if (error.code !== '23505') {
          throw new Error(error.message)
        }
      }
    }
    throw new Error(lastError ?? 'ไม่สามารถสร้างโปรไฟล์ได้')
  }

  async getAccessToken(): Promise<string | null> {
    const { data } = await this.client.auth.getSession()
    return data.session?.access_token ?? null
  }

  async getSession(): Promise<AuthSession | null> {
    const { data } = await this.client.auth.getSession()
    const user = data.session?.user
    if (!user) return null
    const profile = await this.ensureProfile(
      user.id,
      user.email ?? '',
      user.user_metadata,
    )
    return { userId: user.id, email: user.email ?? '', profile }
  }

  onAuthChange(cb: (session: AuthSession | null) => void): () => void {
    let seq = 0
    let disposed = false
    const { data } = this.client.auth.onAuthStateChange((_evt, supaSession) => {
      const mySeq = ++seq
      if (!supaSession?.user) {
        cb(null)
        return
      }
      const user = supaSession.user
      // Defer async Supabase queries outside GoTrue's internal auth lock to prevent deadlocks
      setTimeout(() => {
        if (disposed || mySeq !== seq) return
        void this.ensureProfile(user.id, user.email ?? '', user.user_metadata)
          .then((profile) => {
            if (disposed || mySeq !== seq) return
            cb({ userId: user.id, email: user.email ?? '', profile })
          })
          .catch((err) => {
            if (disposed || mySeq !== seq) return
            const msg = err instanceof Error ? err.message : String(err)
            if (/permanently deleted|jwt|invalid|expired/i.test(msg)) {
              cb(null)
            }
          })
      }, 0)
    })
    return () => {
      disposed = true
      seq++
      data.subscription.unsubscribe()
    }
  }

  async signInWithGoogle(): Promise<AuthSession | null> {
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    })
    if (error) throw new Error(error.message)
    return null
  }

  async signInWithEmail(email: string, password: string): Promise<AuthSession> {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password })
    if (error || !data.user) throw new Error(error?.message ?? 'เข้าสู่ระบบไม่สำเร็จ')
    // First sign-in after email confirmation: use the username chosen at sign-up
    const meta = data.user.user_metadata ?? {}
    const profile = await this.ensureProfile(data.user.id, data.user.email ?? '', meta)
    return { userId: data.user.id, email: data.user.email ?? '', profile }
  }

  async signUpWithEmail(
    email: string,
    password: string,
    rawUsername: string,
    displayName: string,
  ): Promise<AuthSession> {
    const username = sanitizeUsername(rawUsername)
    if (username.length < 3) throw new Error('ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร')
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { data: { username, full_name: displayName } },
    })
    if (error || !data.user) throw new Error(error?.message ?? 'สมัครสมาชิกไม่สำเร็จ')
    // With "Confirm email" on (Supabase default) there is no session yet, so the
    // profile cannot be written under RLS; it is created on first sign-in instead.
    if (!data.session) throw new Error('สร้างบัญชีแล้ว กรุณายืนยันอีเมลจากกล่องจดหมาย แล้วเข้าสู่ระบบอีกครั้ง')
    const profile = await this.ensureProfile(data.user.id, data.user.email ?? '', { username, full_name: displayName })
    return { userId: data.user.id, email: data.user.email ?? '', profile }
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut()
  }

  saveLocalDraft(snapshot: WorldSnapshot, actionLog: ActionLogRow[]): void {
    try {
      const bundle: DraftBundle = { snapshot, actionLog, savedAt: Date.now() }
      localStorage.setItem(DRAFT_KEY, JSON.stringify(bundle))
    } catch {
      // ignore
    }
  }

  loadLocalDraft(): DraftBundle | null {
    try {
      const raw = localStorage.getItem(DRAFT_KEY)
      if (!raw) return null
      const parsed: unknown = JSON.parse(raw)
      return isValidDraftBundle(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  clearLocalDraft(): void {
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {
      // ignore
    }
  }

  private async uploadThumbnailToStorage(userId: string, slug: string, dataUrl?: string | null): Promise<string | null> {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null
    try {
      // Decode base64 data URL directly instead of fetch(dataUrl) so strict CSP connect-src never blocks uploads
      const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i)
      if (!match) return null
      const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase()
      const binary = atob(match[2].replace(/\s+/g, ''))
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      const blob = new Blob([bytes], { type: mime })
      const path = `${userId}/${slug}.jpg`
      const { error } = await this.client.storage
        .from('world-thumbnails')
        .upload(path, blob, { upsert: true, contentType: mime })
      if (error) return null
      const { data } = this.client.storage.from('world-thumbnails').getPublicUrl(path)
      return data?.publicUrl ? `${data.publicUrl}?v=${Date.now()}` : null
    } catch {
      return null
    }
  }

  async saveWorld(input: SaveWorldInput): Promise<PublishedWorld> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนบันทึก')
    const check = validateSnapshot(input.snapshot, input.actionLog, {
      unlockedItems: session.profile.unlocked_items,
    })
    if (!check.ok) throw new Error(check.errors[0])
    const slug = sanitizeSlug(input.slug)
    if (slug.length < 3) throw new Error('ลิงก์เกาะต้องมีอย่างน้อย 3 ตัวอักษร')

    const uploadedUrl = await this.uploadThumbnailToStorage(session.userId, slug, input.thumbnailDataUrl)
    const safeTitle = (input.title.trim() || input.snapshot.meta.title).slice(0, 60)
    const payload: Record<string, unknown> = {
      ...(input.worldId ? { id: input.worldId } : {}),
      owner_id: session.userId,
      slug,
      title: safeTitle,
      weather: input.snapshot.meta.weather,
      snapshot: input.snapshot,
      action_log: input.actionLog,
      stats: check.stats,
      is_public: input.isPublic,
      ...(uploadedUrl
        ? { thumbnail_url: uploadedUrl, thumbnail_data_url: null }
        : input.thumbnailDataUrl
          ? { thumbnail_data_url: input.thumbnailDataUrl }
          : {}),
      ...(input.giftMeta !== undefined ? { gift_meta: input.giftMeta } : {}),
    }
    const worlds = this.client.from('worlds')
    // A restored local draft may know its published slug but not its cloud id.
    let worldId = input.worldId
    if (!worldId) {
      const { data, error } = await worlds.select('id').eq('owner_id', session.userId).eq('slug', slug).maybeSingle()
      if (error) throw new Error(error.message)
      worldId = data?.id
    }
    const write = worldId
      ? worlds.update(payload).eq('id', worldId).eq('owner_id', session.userId)
      : worlds.insert(payload)
    const { data, error } = await write
      .select('*, profiles(username, display_name)')
      .single()
    if (error) throw new Error(error.message)
    return mapWorldRow(data as WorldRowWithProfile)
  }

  async getMyWorlds(): Promise<PublishedWorld[]> {
    const session = await this.getSession()
    if (!session) return []
    const { data, error } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('owner_id', session.userId)
      .order('updated_at', { ascending: false })
    if (error) throw new Error(error.message)
    return ((data ?? []) as WorldRowWithProfile[]).map(mapWorldRow)
  }

  async getWorldBySlug(slug: string): Promise<PublishedWorld | null> {
    const { data, error } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('slug', sanitizeSlug(slug))
      .maybeSingle()
    if (error || !data) return null
    return mapWorldRow(data as WorldRowWithProfile)
  }

  async getWorldByUsername(username: string): Promise<PublishedWorld | null> {
    const { data: prof } = await this.client
      .from('profiles')
      .select('id')
      .eq('username', sanitizeUsername(username))
      .maybeSingle()
    if (!prof) return null
    const { data } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('owner_id', prof.id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    return data ? mapWorldRow(data as WorldRowWithProfile) : null
  }

  async listPublicWorlds(sort: 'recent' | 'popular' | 'elo' = 'popular', limit = 40): Promise<PublishedWorld[]> {
    const col = sort === 'elo' ? 'elo_rating' : sort === 'popular' ? 'visit_count' : 'updated_at'
    const { data, error } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('is_public', true)
      .order(col, { ascending: false })
      .limit(Math.max(1, Math.min(100, limit)))
    if (error) throw new Error(error.message)
    return ((data ?? []) as WorldRowWithProfile[]).map(mapWorldRow)
  }

  async listAllWorldsForAdmin(): Promise<PublishedWorld[]> {
    const { data, error } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .order('updated_at', { ascending: false })
      .limit(60)
    if (error) throw new Error(error.message)
    return ((data ?? []) as WorldRowWithProfile[]).map(mapWorldRow)
  }

  async incrementVisit(worldId: string): Promise<void> {
    await this.client.rpc('increment_world_visit', { p_world_id: worldId })
  }

  async listGuestLanterns(worldId: string): Promise<GuestLantern[]> {
    const { data, error } = await this.client
      .from('guest_lanterns')
      .select('*')
      .eq('world_id', worldId)
      .order('created_at', { ascending: false })
      .limit(80)
    if (error) throw new Error(error.message)
    return (data ?? []) as GuestLantern[]
  }

  async listPublicWorldSummaries(
    sort: 'recent' | 'popular' | 'elo' = 'popular',
    limit = 40,
  ): Promise<PublishedWorld[]> {
    const { data, error } = await this.client.rpc('list_public_worlds_summary', {
      p_sort: sort,
      p_limit: limit,
    })
    if (!error && Array.isArray(data)) {
      return (data as Array<Record<string, unknown>>).map((row) => ({
        id: String(row.id),
        owner_id: String(row.owner_id),
        owner_username: String(row.owner_username ?? 'architect'),
        owner_display_name: String(row.owner_display_name ?? 'Sky Architect'),
        slug: String(row.slug),
        title: String(row.title),
        weather: (row.weather as PublishedWorld['weather']) ?? 'moonlit',
        snapshot: {
          meta: { title: String(row.title), weather: (row.weather as PublishedWorld['weather']) ?? 'moonlit', template: 'starter_keep', description: '' },
          islands: [],
          buildings: [],
          decorations: [],
          residents: [],
          lanterns: [],
          routes: [],
        },
        action_log: [],
        stats: (row.stats as PublishedWorld['stats']) ?? { islands: 1, buildings: 1, decorations: 0, residents: 0, lanterns: 0, routes: 0, maxAltitude: 1200 },
        thumbnail_url: (row.thumbnail_url as string | null) ?? null,
        thumbnail_data_url: (row.thumbnail_url as string | null) ?? (row.thumbnail_data_url as string | null) ?? null,
        is_public: Boolean(row.is_public),
        is_featured_event: Boolean(row.is_featured_event),
        gift_meta: (row.gift_meta as GiftIslandMeta | null) ?? null,
        visit_count: Number(row.visit_count ?? 0),
        elo_rating: Number(row.elo_rating ?? 1200),
        crown_rank: (row.crown_rank as number | null) ?? null,
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      }))
    }
    return this.listPublicWorlds(sort, limit)
  }

  async releaseGuestLantern(worldId: string, input: ReleaseLanternInput): Promise<GuestLantern> {
    const err = validateLanternInput(input)
    if (err) throw new Error(err)
    if (input.tier && input.tier !== 'standard') {
      const { data, error } = await this.client.rpc('release_premium_lantern', {
        p_world_id: worldId,
        p_author_name: input.authorName.trim(),
        p_message: input.message.trim(),
        p_color: input.color || 'gold',
        p_tier: input.tier,
      })
      if (error) throw new Error(error.message)
      return data as GuestLantern
    }
    const session = await this.getSession()
    const { data, error } = await this.client
      .from('guest_lanterns')
      .insert({
        world_id: worldId,
        author_name: input.authorName.trim(),
        author_user_id: session?.userId ?? null,
        message: input.message.trim(),
        color: input.color || 'warm',
        orbit_angle: Math.random() * Math.PI * 2,
        orbit_height: 5.0 + Math.random() * 5.0,
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data as GuestLantern
  }

  async deleteGuestLantern(worldId: string, lanternId: string): Promise<void> {
    const { data, error } = await this.client
      .from('guest_lanterns')
      .delete()
      .eq('id', lanternId)
      .eq('world_id', worldId)
      .select('id')
    if (error) throw new Error(error.message)
    if (!data || data.length === 0) throw new Error('ไม่สามารถลบโคมนี้ได้หรือไม่มีสิทธิ์')
  }

  /* ==================== PHASE 2 SUPABASE METHODS ==================== */

  async listSharedSkyWorlds(limit = 30): Promise<PublishedWorld[]> {
    const list = await this.listPublicWorlds('elo', limit)
    return list.slice(0, limit)
  }

  async listChallenges(): Promise<Challenge[]> {
    const { data, error } = await this.client
      .from('challenges')
      .select('*, winner:worlds!challenges_winner_world_id_fkey(title, profiles(username))')
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
      const winner = row.winner as { title?: string; profiles?: { username?: string } | Array<{ username?: string }> | null } | null | undefined
      const winnerProf = Array.isArray(winner?.profiles) ? winner?.profiles[0] : winner?.profiles
      return {
        ...(row as unknown as Challenge),
        winner_title: winner?.title ?? (row.winner_title as string | null | undefined) ?? null,
        winner_username: winnerProf?.username ?? (row.winner_username as string | null | undefined) ?? null,
      }
    })
  }

  async getActiveChallenge(): Promise<Challenge | null> {
    const list = await this.listChallenges()
    return list.find((c) => c.status === 'active' || c.status === 'voting') ?? list[0] ?? null
  }

  async listChallengeEntries(challengeId: string): Promise<ChallengeEntry[]> {
    const { data, error } = await this.client
      .from('challenge_entries')
      .select('*, worlds(*, profiles(username, display_name))')
      .eq('challenge_id', challengeId)
      .order('elo_rating', { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? [])
      .filter((row: { worlds: WorldRowWithProfile | null }) => Boolean(row.worlds && row.worlds.is_public))
      .map((row: Record<string, unknown>, idx: number) => {
        const baseWorld = mapWorldRow(row.worlds as WorldRowWithProfile)
        const frozenSnap = row.submitted_snapshot as WorldSnapshot | null | undefined
        const frozenWeather = row.submitted_weather as PublishedWorld['weather'] | null | undefined
        const frozenStats = row.submitted_stats as Partial<PublishedWorld['stats']> | null | undefined
        const world: PublishedWorld = frozenSnap
          ? {
              ...baseWorld,
              snapshot: frozenSnap,
              weather: frozenWeather ?? frozenSnap.meta?.weather ?? baseWorld.weather,
              stats: frozenStats ? { ...baseWorld.stats, ...frozenStats } : baseWorld.stats,
            }
          : baseWorld
        return {
          id: String(row.id),
          challenge_id: String(row.challenge_id),
          world_id: String(row.world_id),
          owner_id: String(row.owner_id),
          elo_rating: Number(row.elo_rating ?? 1200),
          wins: Number(row.wins ?? 0),
          losses: Number(row.losses ?? 0),
          matches: Number(row.matches ?? 0),
          rank: idx + 1,
          submitted_at: String(row.submitted_at),
          world,
        }
      })
  }

  async submitChallengeEntry(
    challengeId: string,
    worldId: string,
  ): Promise<{ entry: ChallengeEntry; stardustAwarded: number }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนส่งเกาะเข้าประกวด')

    const { data: chData, error: chErr } = await this.client
      .from('challenges')
      .select('*')
      .eq('id', challengeId)
      .single()
    if (chErr || !chData) throw new Error('ไม่พบโจทย์แข่งขันนี้')
    const ch = chData as Challenge

    const { data: wData, error: wErr } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('id', worldId)
      .eq('owner_id', session.userId)
      .single()
    if (wErr || !wData) throw new Error('ไม่พบเกาะของคุณ')
    const world = mapWorldRow(wData as WorldRowWithProfile)

    const budgetCheck = validateChallengeEntry(world.snapshot, ch.budget)
    if (!budgetCheck.ok) throw new Error(budgetCheck.errors.join(' · '))

    const { data, error } = await this.client
      .from('challenge_entries')
      .upsert(
        {
          challenge_id: challengeId,
          world_id: world.id,
          owner_id: session.userId,
          elo_rating: world.elo_rating || 1200,
        },
        { onConflict: 'challenge_id,owner_id' },
      )
      .select()
      .single()
    if (error) throw new Error(error.message)
    return {
      entry: { ...(data as Omit<ChallengeEntry, 'world'>), world },
      stardustAwarded: 0,
    }
  }

  async getNextDuelMatchup(challengeId: string, recentPairKeys: string[] = []): Promise<DuelMatchup | null> {
    // Prefer server-side matchmaking RPC (CAC-022 / CAC-025) to avoid full-table downloads
    const { data: rpcData, error: rpcErr } = await this.client.rpc('pick_duel_matchup', {
      p_challenge_id: challengeId,
      p_exclude_pairs: recentPairKeys,
    })
    if (!rpcErr) {
      if (rpcData && (rpcData as DuelMatchup).entryA && (rpcData as DuelMatchup).entryB) {
        return rpcData as DuelMatchup
      }
      // Server definitively reports no eligible/unjudged pairs left — do NOT fall back to full-table scan
      return null
    }
    if (rpcErr.code !== 'PGRST202' && rpcErr.code !== '42883') {
      throw new Error(rpcErr.message)
    }

    const { data: chData } = await this.client.from('challenges').select('*').eq('id', challengeId).maybeSingle()
    if (!chData) return null
    const session = await this.getSession()
    const entries = (await this.listChallengeEntries(challengeId)).filter(
      (e) => !session || e.owner_id !== session.userId,
    )
    if (entries.length < 2) return null

    const recent = new Set(recentPairKeys)
    const pairKey = (a: string, b: string) => [a, b].sort().join('::')
    let best: { a: ChallengeEntry; b: ChallengeEntry; score: number } | null = null
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i]
        const b = entries[j]
        const score =
          (recent.has(pairKey(a.id, b.id)) ? 1000 : 0) +
          Math.abs(a.elo_rating - b.elo_rating) * 0.5 +
          Math.random() * 80
        if (!best || score < best.score) best = { a, b, score }
      }
    }
    if (!best) return null
    return { challenge: chData as Challenge, entryA: best.a, entryB: best.b }
  }

  async castDuelVote(
    challengeId: string,
    winnerEntryId: string,
    loserEntryId: string,
  ): Promise<DuelVoteResult> {
    const { data, error } = await this.client.rpc('cast_duel_vote', {
      p_challenge_id: challengeId,
      p_winner_entry_id: winnerEntryId,
      p_loser_entry_id: loserEntryId,
    })
    if (error) throw new Error(error.message)
    return data as DuelVoteResult
  }

  async unlockCosmetic(itemKey: string): Promise<{ stardust: number; gems?: number; unlocked_items: string[] }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนปลดล็อก')
    const check = canPurchaseCosmetic(
      itemKey,
      session.profile.stardust,
      session.profile.unlocked_items,
      session.profile.gems ?? 0,
    )
    if (!check.ok || !check.item) throw new Error(check.error ?? 'ไม่สามารถปลดล็อกได้')

    const { data, error } = await this.client.rpc('unlock_cosmetic', {
      p_item_key: check.item.key,
      p_cost: check.item.cost,
    })
    if (error) throw new Error(error.message)
    return data as { stardust: number; gems?: number; unlocked_items: string[] }
  }

  async createChallenge(input: CreateChallengeInput): Promise<Challenge> {
    const slug = sanitizeSlug(input.slug || input.title)
    if (slug.length < 3) throw new Error('Slug โจทย์ต้องมีอย่างน้อย 3 ตัวอักษร')
    const durationDays = Number.isFinite(input.durationDays) ? Math.max(1, Math.min(90, Math.round(input.durationDays))) : 7
    const now = new Date()
    const { data, error } = await this.client
      .from('challenges')
      .insert({
        slug,
        title: input.title.trim(),
        thai_title: input.thai_title.trim() || input.title.trim(),
        theme_prompt: input.theme_prompt.trim(),
        recommended_weather: input.recommended_weather,
        budget: input.budget,
        status: 'active',
        starts_at: now.toISOString(),
        ends_at: new Date(now.getTime() + durationDays * 24 * 3600 * 1000).toISOString(),
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data as Challenge
  }

  async updateChallengeStatus(challengeId: string, status: ChallengeStatus): Promise<Challenge> {
    const { data, error } = await this.client
      .from('challenges')
      .update({ status })
      .eq('id', challengeId)
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data as Challenge
  }

  async finalizeChallenge(challengeId: string): Promise<{ challenge: Challenge; top3: ChallengeEntry[] }> {
    const { error } = await this.client.rpc('finalize_challenge', { p_challenge_id: challengeId })
    if (error) throw new Error(error.message)
    const { data: ch } = await this.client.from('challenges').select('*').eq('id', challengeId).single()
    const entries = await this.listChallengeEntries(challengeId)
    return { challenge: ch as Challenge, top3: entries.slice(0, 3) }
  }

  async toggleWorldVisibility(worldId: string, isPublic: boolean): Promise<PublishedWorld> {
    const { data, error } = await this.client
      .from('worlds')
      .update({ is_public: isPublic })
      .eq('id', worldId)
      .select('*, profiles(username, display_name)')
      .single()
    if (error) throw new Error(error.message)
    return mapWorldRow(data as WorldRowWithProfile)
  }

  /* ==================== PHASE 3: SKY BRIDGES, GUILDS & BLITZ ==================== */

  getRealtimeClient(): SupabaseClient {
    return this.client
  }

  async listSkyBridges(): Promise<SkyBridge[]> {
    const { data, error } = await this.client
      .from('sky_bridges')
      .select(
        '*, from_w:worlds!sky_bridges_from_world_id_fkey(id, slug, title), to_w:worlds!sky_bridges_to_world_id_fkey(id, slug, title)',
      )
      .order('created_at', { ascending: false })
    if (error) return []
    return (data ?? []).map((row: Record<string, unknown>) => {
      const fromW = (row.from_w as { slug?: string; title?: string } | null) ?? {}
      const toW = (row.to_w as { slug?: string; title?: string } | null) ?? {}
      return {
        id: String(row.id),
        from_world_id: String(row.from_world_id),
        to_world_id: String(row.to_world_id),
        from_slug: fromW.slug ?? '',
        to_slug: toW.slug ?? '',
        from_title: fromW.title ?? 'Sky Island',
        to_title: toW.title ?? 'Sky Island',
        requester_id: String(row.requester_id),
        bridge_type: (row.bridge_type as SkyBridgeType) ?? 'lantern_chain',
        status: (row.status as SkyBridge['status']) ?? 'pending',
        created_at: String(row.created_at),
      }
    })
  }

  async requestSkyBridge(
    fromWorldId: string,
    toWorldId: string,
    bridgeType: SkyBridgeType,
  ): Promise<SkyBridge> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนขอเชื่อมสะพานลอยฟ้า')
    const { data, error } = await this.client
      .from('sky_bridges')
      .insert({
        from_world_id: fromWorldId,
        to_world_id: toWorldId,
        requester_id: session.userId,
        bridge_type: bridgeType,
        status: 'pending',
      })
      .select(
        '*, from_w:worlds!sky_bridges_from_world_id_fkey(id, slug, title), to_w:worlds!sky_bridges_to_world_id_fkey(id, slug, title)',
      )
      .single()
    if (error) throw new Error(error.message)
    const row = data as Record<string, unknown>
    const fromW = (row.from_w as { slug?: string; title?: string } | null) ?? {}
    const toW = (row.to_w as { slug?: string; title?: string } | null) ?? {}
    return {
      id: String(row.id),
      from_world_id: String(row.from_world_id),
      to_world_id: String(row.to_world_id),
      from_slug: fromW.slug ?? '',
      to_slug: toW.slug ?? '',
      from_title: fromW.title ?? 'Sky Island',
      to_title: toW.title ?? 'Sky Island',
      requester_id: String(row.requester_id),
      bridge_type: (row.bridge_type as SkyBridgeType) ?? bridgeType,
      status: (row.status as SkyBridge['status']) ?? 'pending',
      created_at: String(row.created_at),
    }
  }

  async respondSkyBridge(bridgeId: string, accept: boolean): Promise<SkyBridge> {
    const { data, error } = await this.client
      .from('sky_bridges')
      .update({ status: accept ? 'accepted' : 'rejected' })
      .eq('id', bridgeId)
      .select(
        '*, from_w:worlds!sky_bridges_from_world_id_fkey(id, slug, title), to_w:worlds!sky_bridges_to_world_id_fkey(id, slug, title)',
      )
      .single()
    if (error) throw new Error(error.message)
    const row = data as Record<string, unknown>
    const fromW = (row.from_w as { slug?: string; title?: string } | null) ?? {}
    const toW = (row.to_w as { slug?: string; title?: string } | null) ?? {}
    return {
      id: String(row.id),
      from_world_id: String(row.from_world_id),
      to_world_id: String(row.to_world_id),
      from_slug: fromW.slug ?? '',
      to_slug: toW.slug ?? '',
      from_title: fromW.title ?? 'Sky Island',
      to_title: toW.title ?? 'Sky Island',
      requester_id: String(row.requester_id),
      bridge_type: (row.bridge_type as SkyBridgeType) ?? 'lantern_chain',
      status: (row.status as SkyBridge['status']) ?? (accept ? 'accepted' : 'rejected'),
      created_at: String(row.created_at),
    }
  }

  async removeSkyBridge(bridgeId: string): Promise<void> {
    const { error } = await this.client.from('sky_bridges').delete().eq('id', bridgeId)
    if (error) throw new Error(error.message)
  }

  async listSkyGuilds(): Promise<SkyGuild[]> {
    const { data, error } = await this.client
      .from('sky_guilds')
      .select(
        '*, sky_guild_members(world_id, user_id, role, joined_at, worlds(slug, title), profiles(username))',
      )
      .order('created_at', { ascending: false })
    if (error) return []
    return (data ?? []).map((row: Record<string, unknown>) => {
      const rawMembers = (row.sky_guild_members as Array<Record<string, unknown>> | null) ?? []
      const members: SkyGuildMember[] = rawMembers.map((m) => ({
        world_id: String(m.world_id),
        world_slug: String((m.worlds as { slug?: string } | null)?.slug ?? ''),
        world_title: String((m.worlds as { title?: string } | null)?.title ?? 'Sky Island'),
        owner_id: String(m.user_id),
        owner_username: String((m.profiles as { username?: string } | null)?.username ?? 'builder'),
        role: m.role === 'leader' ? 'leader' : 'member',
        joined_at: String(m.joined_at),
      }))
      return {
        id: String(row.id),
        slug: String(row.slug),
        name: String(row.name),
        emblem: String(row.emblem ?? '✦'),
        crest_color: String(row.crest_color ?? '#7be8ff'),
        owner_id: String(row.owner_id),
        member_world_ids: members.map((m) => m.world_id),
        members,
        created_at: String(row.created_at),
      }
    })
  }

  async createSkyGuild(input: CreateSkyGuildInput): Promise<SkyGuild> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนสร้างกิลด์')
    const slug = `${sanitizeSlug(input.name) || 'guild'}-${Math.random().toString(36).slice(2, 6)}`
    const { data, error } = await this.client.rpc('create_sky_guild', {
      p_slug: slug,
      p_name: input.name.trim(),
      p_emblem: input.emblem || '✦',
      p_crest_color: input.crestColor || '#7be8ff',
      p_world_id: input.worldId,
    })
    if (error || !data) throw new Error(error?.message ?? 'สร้างกิลด์ไม่สำเร็จ')
    const createdId = String((data as { id?: string }).id ?? '')
    const all = await this.listSkyGuilds()
    const created = all.find((g) => g.id === createdId)
    if (!created) throw new Error('โหลดข้อมูลกิลด์ไม่สำเร็จ')
    return created
  }

  async joinSkyGuild(guildId: string, worldId: string): Promise<SkyGuild> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนเข้าร่วมกิลด์')
    const { error } = await this.client.from('sky_guild_members').insert({
      guild_id: guildId,
      world_id: worldId,
      user_id: session.userId,
      role: 'member',
    })
    if (error) throw new Error(error.message)
    const all = await this.listSkyGuilds()
    const found = all.find((g) => g.id === guildId)
    if (!found) throw new Error('ไม่พบกิลด์นี้')
    return found
  }

  async leaveSkyGuild(guildId: string, worldId: string): Promise<void> {
    const { error } = await this.client
      .from('sky_guild_members')
      .delete()
      .eq('guild_id', guildId)
      .eq('world_id', worldId)
    if (error) throw new Error(error.message)
    // Clean up empty guild if the departing member was the last member & owner
    const { count } = await this.client
      .from('sky_guild_members')
      .select('world_id', { count: 'exact', head: true })
      .eq('guild_id', guildId)
    if (count === 0) {
      await this.client.from('sky_guilds').delete().eq('id', guildId)
    }
  }

  async awardBlitzReward(
    placement: number,
    participants: number,
    matchId?: string,
  ): Promise<{ stardustAwarded: number; newBalance: number }> {
    if (matchId) {
      const { data, error } = await this.client.rpc('claim_server_blitz_reward', {
        p_match_id: matchId,
      })
      if (error) throw new Error(error.message)
      return data as { stardustAwarded: number; newBalance: number }
    }
    const { data, error } = await this.client.rpc('award_blitz_stardust', {
      p_placement: placement,
      p_participants: participants,
    })
    if (error) {
      return { stardustAwarded: 0, newBalance: 0 }
    }
    return data as { stardustAwarded: number; newBalance: number }
  }

  /* ==================== PRODUCTION TRUST, MODERATION & PDPA ==================== */

  async reportContent(targetType: ContentReportTarget, targetId: string, reason: string): Promise<ContentReport> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนแจ้งรายงาน')
    const { data, error } = await this.client
      .from('content_reports')
      .insert({
        reporter_id: session.userId,
        target_type: targetType,
        target_id: targetId,
        reason: reason.trim(),
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    return data as ContentReport
  }

  async listContentReports(): Promise<ContentReport[]> {
    const { data, error } = await this.client
      .from('content_reports')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) return []
    return (data ?? []) as ContentReport[]
  }

  async resolveContentReport(
    reportId: string,
    status: Exclude<ContentReportStatus, 'open'>,
    note?: string,
  ): Promise<void> {
    const { error } = await this.client
      .from('content_reports')
      .update({ status, resolution_note: note ?? null })
      .eq('id', reportId)
    if (error) throw new Error(error.message)
  }

  async deleteMyAccountData(): Promise<{ deleted: boolean; worldsRemoved: number }> {
    const token = await this.getAccessToken()
    if (token) {
      try {
        const res = await fetch(`${this.supabaseUrl}/functions/v1/delete-account`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: this.anonKey,
            Authorization: `Bearer ${token}`,
          },
          body: '{}',
          signal: AbortSignal.timeout(10000),
        })
        if (res.ok) {
          const json = (await res.json()) as {
            ok?: boolean
            deleted?: boolean
            authDeleted?: boolean
            worldsRemoved?: number
            error?: string
          }
          if (json.ok === false || json.authDeleted === false) {
            throw new Error(json.error ?? 'Failed to delete authentication identity')
          }
          await this.signOut()
          return { deleted: Boolean(json.deleted ?? true), worldsRemoved: Number(json.worldsRemoved ?? 0) }
        }
        // Only fall back to RPC if the delete-account Edge Function is not deployed (404)
        if (res.status !== 404) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string }
          throw new Error(errJson.error ?? 'Failed to erase account data')
        }
      } catch (err) {
        if (err instanceof Error && !/fetch|abort|network/i.test(err.message)) {
          throw err
        }
      }
    }
    const { data, error } = await this.client.rpc('delete_my_account_data')
    if (error) throw new Error(error.message)
    await this.signOut()
    return data as { deleted: boolean; worldsRemoved: number }
  }

  /* ==================== WALLET, TOP-UP & UTILITY PACKS ==================== */

  async listTopUpPackages(): Promise<TopUpPackage[]> {
    const { data, error } = await this.client
      .from('topup_packages')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
    if (error) throw new Error(error.message)
    return (data as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      label: String(row.label),
      thaiLabel: String(row.thai_label),
      priceThb: Number(row.price_thb_satang) / 100,
      priceThbSatang: Number(row.price_thb_satang),
      gemsAmount: Number(row.gems_amount),
      bonusGems: Number(row.bonus_gems ?? 0),
      firstTopUpBonusGems: Number(row.first_topup_bonus_gems ?? 0),
      badge: row.id === 'gems_popular_99' ? 'POPULAR' : row.id === 'gems_sovereign_499' ? 'BEST VALUE' : undefined,
    }))
  }

  async createTopUpCheckout(packageId: string): Promise<TopUpOrder> {
    const token = await this.getAccessToken()
    if (!token) throw new Error('กรุณาเข้าสู่ระบบก่อนเติมเงิน')
    const res = await fetch(`${this.supabaseUrl}/functions/v1/topup-checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: this.anonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ packageId }),
      signal: AbortSignal.timeout(10000),
    })
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      error?: string
      orderId?: string
      checkoutUrl?: string
      amountThbSatang?: number
      gemsExpected?: number
    }
    if (!res.ok || !json.ok || !json.orderId) {
      throw new Error(json.error ?? 'ไม่สามารถสร้างคำสั่งซื้อได้')
    }
    const session = await this.getSession()
    return {
      id: json.orderId,
      user_id: session?.userId ?? '',
      package_id: packageId,
      provider: 'stripe',
      amount_thb_satang: json.amountThbSatang ?? 0,
      gems_expected: json.gemsExpected ?? 0,
      gems_credited: 0,
      status: 'pending',
      checkout_url: json.checkoutUrl ?? null,
      created_at: new Date().toISOString(),
    }
  }

  async listTopUpOrders(): Promise<TopUpOrder[]> {
    const { data, error } = await this.client
      .from('topup_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30)
    if (error) return []
    return (data ?? []) as TopUpOrder[]
  }

  async listWalletLedger(limit = 50): Promise<WalletLedgerEntry[]> {
    const { data, error } = await this.client
      .from('wallet_ledger')
      .select('id, currency, delta, balance_after, reason, ref_id, created_at')
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) return []
    return (data ?? []) as WalletLedgerEntry[]
  }

  async purchaseUtilityPack(packKey: string): Promise<{ gems: number; ai_credits: number; max_world_slots: number }> {
    const { data, error } = await this.client.rpc('purchase_utility_pack', { p_pack_key: packKey })
    if (error) throw new Error(error.message)
    return data as { gems: number; ai_credits: number; max_world_slots: number }
  }

  async redeemPromoCode(
    code: string,
  ): Promise<{ gemsAwarded: number; stardustAwarded: number; aiCreditsAwarded: number; message: string }> {
    const { data, error } = await this.client.rpc('redeem_promo_code', { p_code: code })
    if (error) throw new Error(error.message)
    const row = data as {
      ok?: boolean
      error?: string
      gemsAwarded?: number
      stardustAwarded?: number
      aiCreditsAwarded?: number
      message?: string
    } | null
    if (row && row.ok === false) {
      throw new Error(row.error || 'Promo code could not be redeemed')
    }
    return row as { gemsAwarded: number; stardustAwarded: number; aiCreditsAwarded: number; message: string }
  }

  /* ==================== ISLAND TROPHIES & SKY SEASON PASS ==================== */

  async listWorldTrophies(worldId: string): Promise<WorldTrophy[]> {
    const { data, error } = await this.client
      .from('world_trophies')
      .select('*')
      .eq('world_id', worldId)
      .order('awarded_at', { ascending: false })
    if (error) return []
    return (data ?? []) as WorldTrophy[]
  }

  async getActiveSeason(): Promise<{ season: SeasonInfo; progress: SeasonProgress } | null> {
    const { data: sData, error: sErr } = await this.client
      .from('seasons')
      .select('*')
      .eq('is_active', true)
      .order('starts_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (sErr) throw new Error(sErr.message)
    if (!sData) return null
    const season = sData as SeasonInfo
    const session = await this.getSession()
    if (!session) {
      return {
        season,
        progress: { season_id: season.id, xp: 0, has_premium: false, claimed_free_levels: [], claimed_premium_levels: [] },
      }
    }
    const { data: pData, error: pErr } = await this.client
      .from('season_progress')
      .select('*')
      .eq('season_id', season.id)
      .eq('user_id', session.userId)
      .maybeSingle()
    if (pErr) throw new Error(pErr.message)
    return {
      season,
      progress: (pData as SeasonProgress | null) ?? {
        season_id: season.id,
        xp: 0,
        has_premium: false,
        claimed_free_levels: [],
        claimed_premium_levels: [],
      },
    }
  }

  async unlockSeasonPass(seasonId: string): Promise<{ gems: number; has_premium: boolean }> {
    const { data, error } = await this.client.rpc('unlock_season_pass', { p_season_id: seasonId })
    if (error) throw new Error(error.message)
    return data as { gems: number; has_premium: boolean }
  }

  async claimSeasonReward(
    seasonId: string,
    level: number,
    track: 'free' | 'premium',
  ): Promise<{ ok: boolean; stardust: number; unlocked_items: string[]; ai_credits: number }> {
    const { data, error } = await this.client.rpc('claim_season_reward', {
      p_season_id: seasonId,
      p_level: level,
      p_track: track,
    })
    if (error) throw new Error(error.message)
    return data as { ok: boolean; stardust: number; unlocked_items: string[]; ai_credits: number }
  }

  /* ==================== CREATOR BLUEPRINT MARKETPLACE & SERVER BLITZ ==================== */

  async listBlueprints(): Promise<BlueprintItem[]> {
    const { data, error } = await this.client.rpc('list_blueprint_catalog')
    if (error) throw new Error(error.message)
    return (data ?? []) as BlueprintItem[]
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

    const { data, error } = await this.client
      .from('blueprints')
      .insert({
        creator_id: session.userId,
        source_world_id: input.sourceWorldId ?? null,
        title,
        description,
        kind: input.kind,
        snapshot: input.snapshot,
        price_gems: Math.max(5, Math.min(2000, Math.round(rawPrice))),
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    const row = data as Record<string, unknown>
    return {
      id: String(row.id),
      creator_id: session.userId,
      creator_username: session.profile.username,
      source_world_id: (row.source_world_id as string | null) ?? null,
      title: String(row.title),
      description: String(row.description ?? ''),
      kind: row.kind === 'triggers' ? 'triggers' : 'island',
      snapshot: row.snapshot as WorldSnapshot,
      price_gems: Number(row.price_gems),
      sales_count: 0,
      is_published: true,
      owned: true,
      created_at: String(row.created_at),
    }
  }

  async purchaseBlueprint(blueprintId: string, expectedPriceGems?: number): Promise<{ blueprint: BlueprintItem; gems: number }> {
    const args: Record<string, unknown> = { p_blueprint_id: blueprintId }
    if (expectedPriceGems !== undefined && Number.isFinite(expectedPriceGems)) {
      args.p_expected_price_gems = Math.round(expectedPriceGems)
    }
    const { data, error } = await this.client.rpc('purchase_blueprint', args)
    if (error) throw new Error(error.message)
    const result = data as { gems: number; blueprint: BlueprintItem }
    return { gems: result.gems, blueprint: { ...result.blueprint, owned: true } }
  }

  async createServerBlitzMatch(
    roomCode: string,
    themeId: string,
    durationSec: number,
  ): Promise<ServerBlitzMatch | null> {
    const { data, error } = await this.client.rpc('create_blitz_match', {
      p_room_code: roomCode,
      p_theme_id: themeId,
      p_duration_sec: durationSec,
    })
    if (error) return null
    return data as ServerBlitzMatch
  }

  async joinServerBlitzMatch(roomCode: string): Promise<ServerBlitzMatch | null> {
    const { data, error } = await this.client.rpc('join_blitz_match_by_code', {
      p_room_code: roomCode,
    })
    if (error) return null
    return data as ServerBlitzMatch
  }

  async advanceServerBlitzPhase(matchId: string, phase: 'building' | 'touring'): Promise<void> {
    const { error } = await this.client.rpc('advance_blitz_phase', {
      p_match_id: matchId,
      p_phase: phase,
    })
    if (error) throw new Error(error.message)
  }

  async finalizeServerBlitzMatch(matchId: string): Promise<void> {
    const { error } = await this.client.rpc('finalize_blitz_match', {
      p_match_id: matchId,
    })
    if (error) throw new Error(error.message)
  }

  async submitServerBlitzVote(matchId: string, targetUserId: string, stars: number): Promise<void> {
    const { error } = await this.client.rpc('submit_blitz_vote', {
      p_match_id: matchId,
      p_target_user_id: targetUserId,
      p_stars: stars,
    })
    if (error) throw new Error(error.message)
  }
}
