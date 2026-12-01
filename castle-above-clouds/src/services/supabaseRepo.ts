import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { ECONOMY, canPurchaseCosmetic } from '../domain/cosmetics'
import type {
  ActionLogRow,
  Challenge,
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
  SkyGuildMember,
  WorldSnapshot,
} from '../sql/types'
import { validateChallengeEntry, validateSnapshot } from '../sql/validator'
import {
  type AuthSession,
  type CloudRepository,
  type CreateChallengeInput,
  type CreateSkyGuildInput,
  type DraftBundle,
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
  thumbnail_data_url: string | null
  is_public: boolean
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
    thumbnail_data_url: row.thumbnail_data_url,
    is_public: row.is_public,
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
    unlocked_items: Array.isArray(raw.unlocked_items) ? (raw.unlocked_items as string[]) : [],
    badges: Array.isArray(raw.badges) ? (raw.badges as string[]) : [],
    is_admin: Boolean(raw.is_admin),
    created_at: String(raw.created_at ?? new Date().toISOString()),
  }
}

export class SupabaseRepository implements CloudRepository {
  readonly mode = 'supabase' as const
  private client: SupabaseClient

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey)
  }

  private async ensureProfile(userId: string, email: string, hintName?: string): Promise<Profile> {
    const { data: existing } = await this.client.from('profiles').select('*').eq('id', userId).maybeSingle()
    if (existing) return normalizeProfileRow(existing as Record<string, unknown>)

    const base = sanitizeUsername(hintName || email.split('@')[0] || 'architect') || 'architect'
    const suffix = userId.slice(0, 4)
    const username = (base.length >= 3 ? base : `${base}_${suffix}`).slice(0, 24)
    const { data, error } = await this.client
      .from('profiles')
      .upsert({
        id: userId,
        username,
        display_name: hintName || email.split('@')[0] || 'Sky Architect',
        avatar_url: null,
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    return normalizeProfileRow(data as Record<string, unknown>)
  }

  async getSession(): Promise<AuthSession | null> {
    const { data } = await this.client.auth.getSession()
    const user = data.session?.user
    if (!user) return null
    const profile = await this.ensureProfile(
      user.id,
      user.email ?? '',
      String(user.user_metadata?.full_name ?? user.user_metadata?.username ?? ''),
    )
    return { userId: user.id, email: user.email ?? '', profile }
  }

  onAuthChange(cb: (session: AuthSession | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange(async (_evt, supaSession) => {
      if (!supaSession?.user) {
        cb(null)
        return
      }
      try {
        const profile = await this.ensureProfile(supaSession.user.id, supaSession.user.email ?? '')
        cb({ userId: supaSession.user.id, email: supaSession.user.email ?? '', profile })
      } catch {
        cb(null)
      }
    })
    return () => data.subscription.unsubscribe()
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
    const profile = await this.ensureProfile(data.user.id, data.user.email ?? '')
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
    const profile = await this.ensureProfile(data.user.id, data.user.email ?? '', displayName)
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
      return raw ? (JSON.parse(raw) as DraftBundle) : null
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

  async saveWorld(input: SaveWorldInput): Promise<PublishedWorld> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนบันทึก')
    const check = validateSnapshot(input.snapshot, input.actionLog)
    if (!check.ok) throw new Error(check.errors[0])
    const slug = sanitizeSlug(input.slug)
    if (slug.length < 3) throw new Error('ลิงก์เกาะต้องมีอย่างน้อย 3 ตัวอักษร')

    const payload = {
      ...(input.worldId ? { id: input.worldId } : {}),
      owner_id: session.userId,
      slug,
      title: input.title.trim() || input.snapshot.meta.title,
      weather: input.snapshot.meta.weather,
      snapshot: input.snapshot,
      action_log: input.actionLog,
      stats: check.stats,
      thumbnail_data_url: input.thumbnailDataUrl ?? null,
      is_public: input.isPublic,
    }
    const { data, error } = await this.client
      .from('worlds')
      .upsert(payload, { onConflict: 'slug' })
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

  async listPublicWorlds(sort: 'recent' | 'popular' | 'elo' = 'popular'): Promise<PublishedWorld[]> {
    const col = sort === 'elo' ? 'elo_rating' : sort === 'popular' ? 'visit_count' : 'updated_at'
    const { data, error } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('is_public', true)
      .order(col, { ascending: false })
      .limit(40)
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

  async releaseGuestLantern(worldId: string, input: ReleaseLanternInput): Promise<GuestLantern> {
    const err = validateLanternInput(input)
    if (err) throw new Error(err)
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

  async deleteGuestLantern(_worldId: string, lanternId: string): Promise<void> {
    const { error } = await this.client.from('guest_lanterns').delete().eq('id', lanternId)
    if (error) throw new Error(error.message)
  }

  /* ==================== PHASE 2 SUPABASE METHODS ==================== */

  async listSharedSkyWorlds(limit = 30): Promise<PublishedWorld[]> {
    const list = await this.listPublicWorlds('elo')
    return list.slice(0, limit)
  }

  async listChallenges(): Promise<Challenge[]> {
    const { data, error } = await this.client
      .from('challenges')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []) as Challenge[]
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
      .filter((row: { worlds: WorldRowWithProfile | null }) => Boolean(row.worlds))
      .map((row: Record<string, unknown>, idx: number) => ({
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
        world: mapWorldRow(row.worlds as WorldRowWithProfile),
      }))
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

  async unlockCosmetic(itemKey: string): Promise<{ stardust: number; unlocked_items: string[] }> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนปลดล็อก')
    const check = canPurchaseCosmetic(itemKey, session.profile.stardust, session.profile.unlocked_items)
    if (!check.ok || !check.item) throw new Error(check.error ?? 'ไม่สามารถปลดล็อกได้')

    const { data, error } = await this.client.rpc('unlock_cosmetic', {
      p_item_key: check.item.key,
      p_cost: check.item.cost,
    })
    if (error) throw new Error(error.message)
    return data as { stardust: number; unlocked_items: string[] }
  }

  async createChallenge(input: CreateChallengeInput): Promise<Challenge> {
    const now = new Date()
    const { data, error } = await this.client
      .from('challenges')
      .insert({
        slug: sanitizeSlug(input.slug || input.title),
        title: input.title,
        thai_title: input.thai_title,
        theme_prompt: input.theme_prompt,
        recommended_weather: input.recommended_weather,
        budget: input.budget,
        status: 'active',
        starts_at: now.toISOString(),
        ends_at: new Date(now.getTime() + Math.max(1, input.durationDays) * 24 * 3600 * 1000).toISOString(),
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
    const { data, error } = await this.client
      .from('sky_guilds')
      .insert({
        slug,
        name: input.name.trim(),
        emblem: input.emblem || '✦',
        crest_color: input.crestColor || '#7be8ff',
        owner_id: session.userId,
      })
      .select()
      .single()
    if (error || !data) throw new Error(error?.message ?? 'สร้างกิลด์ไม่สำเร็จ')

    const { error: mErr } = await this.client.from('sky_guild_members').insert({
      guild_id: data.id,
      world_id: input.worldId,
      user_id: session.userId,
      role: 'leader',
    })
    if (mErr) throw new Error(mErr.message)
    const all = await this.listSkyGuilds()
    const created = all.find((g) => g.id === data.id)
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
  }

  async awardBlitzReward(
    placement: number,
    participants: number,
  ): Promise<{ stardustAwarded: number; newBalance: number }> {
    const { data, error } = await this.client.rpc('award_blitz_stardust', {
      p_placement: placement,
      p_participants: participants,
    })
    if (error) {
      return { stardustAwarded: 0, newBalance: 0 }
    }
    return data as { stardustAwarded: number; newBalance: number }
  }
}
