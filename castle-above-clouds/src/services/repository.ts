import type {
  ActionLogRow,
  GuestLantern,
  Profile,
  PublishedWorld,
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
  listPublicWorlds(sort?: 'recent' | 'popular'): Promise<PublishedWorld[]>
  incrementVisit(worldId: string): Promise<void>

  // Guest Lanterns
  listGuestLanterns(worldId: string): Promise<GuestLantern[]>
  releaseGuestLantern(worldId: string, input: ReleaseLanternInput): Promise<GuestLantern>
  deleteGuestLantern(worldId: string, lanternId: string): Promise<void>
}
