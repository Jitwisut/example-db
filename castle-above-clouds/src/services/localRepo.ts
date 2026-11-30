import type {
  ActionLogRow,
  GuestLantern,
  Profile,
  PublishedWorld,
  WorldSnapshot,
} from '../sql/types'
import { computeWorldStats, validateSnapshot } from '../sql/validator'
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

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const KEYS = {
  session: 'cac_local_session_v1',
  users: 'cac_local_users_v1',
  worlds: 'cac_local_worlds_v1',
  lanterns: 'cac_local_guest_lanterns_v1',
  draft: 'cac_local_draft_v1',
}

interface StoredUser {
  id: string
  email: string
  password: string
  profile: Profile
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`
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

function createSeedWorlds(): { worlds: PublishedWorld[]; lanterns: GuestLantern[] } {
  const now = new Date().toISOString()

  const auroraSnapshot: WorldSnapshot = {
    meta: {
      title: 'Aurora Spire Citadel',
      weather: 'aurora',
      template: 'starter_keep',
      description: 'ปราสาทคริสตัลใต้แสงเหนือพร้อมหอดูดาวและน้ำตกเรืองแสง',
    },
    islands: [
      { id: 1, name: 'Aurora Crown', altitude: 1236, district: 'Citadel', radius: 9.2, x: 0, z: 0, seed: 412 },
      { id: 2, name: 'Crystal Perch', altitude: 1248, district: 'Observatory', radius: 4.2, x: -17, z: -8, seed: 518 },
    ],
    buildings: [
      { id: 1, island_id: 1, name: 'Frost Keep', type: 'keep', roof_color: 'blue', occupied: 1, x: 0, z: -1.6, rot_y: 0, scale: 1.0 },
      { id: 2, island_id: 1, name: 'North Gate', type: 'gatehouse', roof_color: 'purple', occupied: 1, x: 0, z: 5.0, rot_y: 0, scale: 1.0 },
      { id: 3, island_id: 1, name: 'Astral Dome', type: 'observatory', roof_color: 'cyan', occupied: 1, x: 4.2, z: -1.5, rot_y: -0.4, scale: 1.0 },
      { id: 4, island_id: 1, name: 'West Spire', type: 'tower', roof_color: 'purple', occupied: 1, x: -4.2, z: -1.8, rot_y: 0.4, scale: 1.0 },
      { id: 5, island_id: 2, name: 'Star Mill', type: 'windmill', roof_color: 'blue', occupied: 1, x: 0, z: 0, rot_y: 0.5, scale: 1.0 },
    ],
    decorations: [
      { id: 1, island_id: 1, kind: 'waterfall', color: 'cyan', x: 6.8, z: 4.6, y_offset: 0, rot_y: 0.9, scale: 1.1 },
      { id: 2, island_id: 1, kind: 'crystal_cluster', color: 'cyan', x: -5.4, z: 2.2, y_offset: 0, rot_y: 0.2, scale: 1.25 },
      { id: 3, island_id: 1, kind: 'crystal_cluster', color: 'purple', x: 5.2, z: 2.0, y_offset: 0, rot_y: 1.1, scale: 1.2 },
      { id: 4, island_id: 1, kind: 'magic_fountain', color: 'cyan', x: 0, z: 2.1, y_offset: 0, rot_y: 0, scale: 1.05 },
      { id: 5, island_id: 1, kind: 'glow_tree', color: 'cyan', x: -5.6, z: -4.0, y_offset: 0, rot_y: 0, scale: 1.1 },
      { id: 6, island_id: 1, kind: 'airship', color: 'blue', x: 0, z: 0, y_offset: 10, rot_y: 0, scale: 1.0 },
      { id: 7, island_id: 2, kind: 'pine_tree', color: 'green', x: -2.0, z: 1.6, y_offset: 0, rot_y: 0, scale: 1.1 },
    ],
    residents: [
      { id: 1, building_id: 1, name: 'Aria Frost', occupation: 'queen', age: 28 },
      { id: 2, building_id: 3, name: 'Lyra Star', occupation: 'astronomer', age: 34 },
    ],
    lanterns: [
      { id: 1, building_id: 1, island_id: null, brightness: 0.95, active: 1, color: 'cyan', x: null, z: null },
      { id: 2, building_id: 2, island_id: null, brightness: 0.9, active: 1, color: 'purple', x: null, z: null },
      { id: 3, building_id: 3, island_id: null, brightness: 0.9, active: 1, color: 'cyan', x: null, z: null },
      { id: 4, building_id: 4, island_id: null, brightness: 0.85, active: 1, color: 'pink', x: null, z: null },
    ],
    routes: [{ id: 1, from_island_id: 1, to_island_id: 2, route_type: 'sky ferry' }],
  }

  const sakuraSnapshot: WorldSnapshot = {
    meta: {
      title: 'Sakura Dawn Sanctuary',
      weather: 'dawn',
      template: 'blank_isle',
      description: 'สวนซากุระลอยฟ้ายามรุ่งสางพร้อมบ่อน้ำพุและบอลลูนทองคำ',
    },
    islands: [
      { id: 1, name: 'Blossom Haven', altitude: 1218, district: 'Garden', radius: 9.0, x: 0, z: 0, seed: 777 },
    ],
    buildings: [
      { id: 1, island_id: 1, name: 'Blossom Hall', type: 'hall', roof_color: 'pink', occupied: 1, x: 0, z: -1.8, rot_y: 0, scale: 1.05 },
      { id: 2, island_id: 1, name: 'Tea Cottage', type: 'cottage', roof_color: 'cream', occupied: 1, x: -3.8, z: 1.4, rot_y: 0.55, scale: 1.0 },
      { id: 3, island_id: 1, name: 'Bell Tower', type: 'tower', roof_color: 'gold', occupied: 1, x: 4.1, z: -1.4, rot_y: -0.4, scale: 0.95 },
    ],
    decorations: [
      { id: 1, island_id: 1, kind: 'sakura_tree', color: 'pink', x: -4.8, z: -3.2, y_offset: 0, rot_y: 0.2, scale: 1.3 },
      { id: 2, island_id: 1, kind: 'sakura_tree', color: 'pink', x: 4.8, z: 2.5, y_offset: 0, rot_y: 1.2, scale: 1.25 },
      { id: 3, island_id: 1, kind: 'sakura_tree', color: 'pink', x: -1.8, z: -5.4, y_offset: 0, rot_y: 2.1, scale: 1.1 },
      { id: 4, island_id: 1, kind: 'flower_garden', color: 'pink', x: 0.2, z: 2.6, y_offset: 0, rot_y: 0, scale: 1.15 },
      { id: 5, island_id: 1, kind: 'bridge_arch', color: 'warm', x: 0.2, z: 5.5, y_offset: 0, rot_y: 0, scale: 1.0 },
      { id: 6, island_id: 1, kind: 'waterfall', color: 'cyan', x: 6.4, z: -4.4, y_offset: 0, rot_y: 2.1, scale: 1.0 },
      { id: 7, island_id: 1, kind: 'hot_air_balloon', color: 'gold', x: 0, z: 0, y_offset: 8, rot_y: 0, scale: 1.05 },
      { id: 8, island_id: 1, kind: 'birds', color: 'white', x: 0, z: 0, y_offset: 12, rot_y: 0, scale: 1.0 },
    ],
    residents: [
      { id: 1, building_id: 1, name: 'Kaito Hana', occupation: 'gardener', age: 26 },
      { id: 2, building_id: 2, name: 'Mina Tea', occupation: 'brewer', age: 24 },
    ],
    lanterns: [
      { id: 1, building_id: 1, island_id: null, brightness: 0.9, active: 1, color: 'pink', x: null, z: null },
      { id: 2, building_id: 2, island_id: null, brightness: 0.85, active: 1, color: 'warm', x: null, z: null },
      { id: 3, building_id: 3, island_id: null, brightness: 0.9, active: 1, color: 'gold', x: null, z: null },
    ],
    routes: [],
  }

  const auroraActionLog: ActionLogRow[] = [
    { seq: 1, ts: Date.now() - 40000, source: 'ui', summary: 'วางปราสาท Frost Keep', sql_text: "UPDATE buildings SET roof_color = 'blue' WHERE id = 1;" },
    { seq: 2, ts: Date.now() - 30000, source: 'ui', summary: 'เปลี่ยนอากาศเป็นแสงเหนือ', sql_text: "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', 'aurora');" },
    { seq: 3, ts: Date.now() - 20000, source: 'ui', summary: 'วางซุ้มประตูป้อม North Gate', sql_text: "INSERT INTO buildings (island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (1, 'North Gate', 'gatehouse', 'purple', 1, 0, 5.0, 0, 1.0);" },
    { seq: 4, ts: Date.now() - 10000, source: 'sql', summary: 'SQL Rune: ไฟสีแสงเหนือ', sql_text: "UPDATE lanterns SET color = 'cyan' WHERE id IN (1, 3);" },
  ]

  const worlds: PublishedWorld[] = [
    {
      id: 'seed_world_aurora',
      owner_id: 'seed_user_aria',
      owner_username: 'aria_sky',
      owner_display_name: 'Aria Frost',
      slug: 'aurora-citadel',
      title: auroraSnapshot.meta.title,
      weather: auroraSnapshot.meta.weather,
      snapshot: auroraSnapshot,
      action_log: auroraActionLog,
      stats: computeWorldStats(auroraSnapshot),
      thumbnail_data_url: null,
      is_public: true,
      visit_count: 128,
      created_at: now,
      updated_at: now,
    },
    {
      id: 'seed_world_sakura',
      owner_id: 'seed_user_kaito',
      owner_username: 'kaito_cloud',
      owner_display_name: 'Kaito Hana',
      slug: 'sakura-sanctuary',
      title: sakuraSnapshot.meta.title,
      weather: sakuraSnapshot.meta.weather,
      snapshot: sakuraSnapshot,
      action_log: [],
      stats: computeWorldStats(sakuraSnapshot),
      thumbnail_data_url: null,
      is_public: true,
      visit_count: 94,
      created_at: now,
      updated_at: now,
    },
  ]

  const lanterns: GuestLantern[] = [
    {
      id: 'seed_gl_1',
      world_id: 'seed_world_aurora',
      author_name: 'Namo',
      message: 'แสงเหนือกับน้ำตกสวยมากครับ! ขอจุดโคมสีฟ้าไว้หน้าปราสาทนะ ✨',
      color: 'cyan',
      orbit_angle: 0.6,
      orbit_height: 6.2,
      created_at: now,
    },
    {
      id: 'seed_gl_2',
      world_id: 'seed_world_aurora',
      author_name: 'Ploy',
      message: 'หอดูดาวหมุนได้ด้วย ว้าวมากก!',
      color: 'purple',
      orbit_angle: 2.8,
      orbit_height: 7.4,
      created_at: now,
    },
    {
      id: 'seed_gl_3',
      world_id: 'seed_world_sakura',
      author_name: 'Mek',
      message: 'บรรยากาศรุ่งสางกับซากุระอบอุ่นสุด ๆ 🌸',
      color: 'pink',
      orbit_angle: 1.4,
      orbit_height: 5.8,
      created_at: now,
    },
  ]

  return { worlds, lanterns }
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
      return raw ? (JSON.parse(raw) as T) : fallback
    } catch {
      return fallback
    }
  }

  private writeJson(key: string, value: unknown) {
    this.storage.setItem(key, JSON.stringify(value))
  }

  private ensureSeeded() {
    const existing = this.readJson<PublishedWorld[] | null>(KEYS.worlds, null)
    if (!existing) {
      const seed = createSeedWorlds()
      this.writeJson(KEYS.worlds, seed.worlds)
      this.writeJson(KEYS.lanterns, seed.lanterns)
    }
  }

  private notifyAuth(session: AuthSession | null) {
    for (const cb of this.listeners) cb(session)
  }

  async getSession(): Promise<AuthSession | null> {
    return this.readJson<AuthSession | null>(KEYS.session, null)
  }

  onAuthChange(cb: (session: AuthSession | null) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  async signInWithGoogle(): Promise<AuthSession> {
    // One-click dev account in Local Mode
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    let dev = users.find((u) => u.profile.username === 'sky_architect')
    if (!dev) {
      dev = {
        id: uid('user'),
        email: 'architect@local.sky',
        password: '',
        profile: {
          id: uid('prof'),
          username: 'sky_architect',
          display_name: 'Sky Architect',
          avatar_url: null,
          created_at: new Date().toISOString(),
        },
      }
      dev.profile.id = dev.id
      users.push(dev)
      this.writeJson(KEYS.users, users)
    }
    const session: AuthSession = { userId: dev.id, email: dev.email, profile: dev.profile }
    this.writeJson(KEYS.session, session)
    this.notifyAuth(session)
    return session
  }

  async signInWithEmail(email: string, password: string): Promise<AuthSession> {
    const cleanEmail = email.trim().toLowerCase()
    const users = this.readJson<StoredUser[]>(KEYS.users, [])
    const found = users.find((u) => u.email === cleanEmail && u.password === password)
    if (!found) throw new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง (ใน Local Mode กดสมัครใหม่หรือใช้ Quick Sign-In ได้เลย)')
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
    const user: StoredUser = {
      id,
      email: cleanEmail,
      password,
      profile: {
        id,
        username,
        display_name: displayName.trim() || username,
        avatar_url: null,
        created_at: new Date().toISOString(),
      },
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

  saveLocalDraft(snapshot: WorldSnapshot, actionLog: ActionLogRow[]): void {
    const bundle: DraftBundle = { snapshot, actionLog, savedAt: Date.now() }
    this.writeJson(KEYS.draft, bundle)
  }

  loadLocalDraft(): DraftBundle | null {
    return this.readJson<DraftBundle | null>(KEYS.draft, null)
  }

  clearLocalDraft(): void {
    this.storage.removeItem(KEYS.draft)
  }

  async saveWorld(input: SaveWorldInput): Promise<PublishedWorld> {
    const session = await this.getSession()
    if (!session) throw new Error('กรุณาเข้าสู่ระบบก่อนบันทึกขึ้นออนไลน์')

    const check = validateSnapshot(input.snapshot, input.actionLog)
    if (!check.ok) throw new Error(check.errors[0])

    const slug = sanitizeSlug(input.slug)
    if (slug.length < 3) throw new Error('ลิงก์เกาะ (slug) ต้องมีอย่างน้อย 3 ตัวอักษร (a-z, 0-9, -)')

    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, [])
    const conflict = worlds.find((w) => w.slug === slug && w.owner_id !== session.userId)
    if (conflict) throw new Error(`ลิงก์ /visit/${slug} ถูกใช้งานแล้ว กรุณาเปลี่ยนชื่อลิงก์`)

    const now = new Date().toISOString()
    const existingIdx = worlds.findIndex(
      (w) => (input.worldId && w.id === input.worldId) || (w.owner_id === session.userId && w.slug === slug),
    )

    const record: PublishedWorld = {
      id: existingIdx >= 0 ? worlds[existingIdx].id : uid('world'),
      owner_id: session.userId,
      owner_username: session.profile.username,
      owner_display_name: session.profile.display_name,
      slug,
      title: input.title.trim() || input.snapshot.meta.title,
      weather: input.snapshot.meta.weather,
      snapshot: input.snapshot,
      action_log: input.actionLog,
      stats: check.stats,
      thumbnail_data_url: input.thumbnailDataUrl ?? (existingIdx >= 0 ? worlds[existingIdx].thumbnail_data_url : null),
      is_public: input.isPublic,
      visit_count: existingIdx >= 0 ? worlds[existingIdx].visit_count : 0,
      created_at: existingIdx >= 0 ? worlds[existingIdx].created_at : now,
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

  async listPublicWorlds(sort: 'recent' | 'popular' = 'popular'): Promise<PublishedWorld[]> {
    const worlds = this.readJson<PublishedWorld[]>(KEYS.worlds, []).filter((w) => w.is_public)
    if (sort === 'popular') {
      return [...worlds].sort((a, b) => b.visit_count - a.visit_count)
    }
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
    const all = this.readJson<GuestLantern[]>(KEYS.lanterns, [])
    const existingCount = all.filter((l) => l.world_id === worldId).length

    const lantern: GuestLantern = {
      id: uid('gl'),
      world_id: worldId,
      author_name: input.authorName.trim(),
      author_user_id: session?.userId ?? null,
      message: input.message.trim(),
      color: input.color || 'warm',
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
}
