import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import type { ActionLogRow, GuestLantern, Profile, PublishedWorld, WorldSnapshot } from '../sql/types'
import { validateSnapshot } from '../sql/validator'
import {
  type AuthSession,
  type CloudRepository,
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
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export class SupabaseRepository implements CloudRepository {
  readonly mode = 'supabase' as const
  private client: SupabaseClient

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey)
  }

  private async ensureProfile(userId: string, email: string, hintName?: string): Promise<Profile> {
    const { data: existing } = await this.client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    if (existing) return existing as Profile

    const base = sanitizeUsername(hintName || email.split('@')[0] || 'architect') || 'architect'
    const suffix = userId.slice(0, 4)
    const username = (base.length >= 3 ? base : `${base}_${suffix}`).slice(0, 24)
    const profile: Omit<Profile, 'created_at'> = {
      id: userId,
      username,
      display_name: hintName || email.split('@')[0] || 'Sky Architect',
      avatar_url: null,
    }
    const { data, error } = await this.client.from('profiles').upsert(profile).select().single()
    if (error) throw new Error(error.message)
    return data as Profile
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
      // Ignore quota errors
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

  async listPublicWorlds(sort: 'recent' | 'popular' = 'popular'): Promise<PublishedWorld[]> {
    const { data, error } = await this.client
      .from('worlds')
      .select('*, profiles(username, display_name)')
      .eq('is_public', true)
      .order(sort === 'popular' ? 'visit_count' : 'updated_at', { ascending: false })
      .limit(36)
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
}
