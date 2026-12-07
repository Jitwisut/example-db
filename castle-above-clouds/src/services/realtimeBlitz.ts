import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  BlitzPhase,
  BlitzPlayer,
  BlitzRoomState,
  BlitzTheme,
  BuildingRow,
  DecorationRow,
  LanternRow,
  WorldSnapshot,
} from '../sql/types'

export const BLITZ_THEMES: BlitzTheme[] = [
  {
    id: 'sakura-citadel',
    title: 'Floating Sakura Citadel',
    thaiTitle: 'ปราสาทซากุระกลางเมฆ',
    prompt: 'เนรมิตปราสาทคู่กับสวนซากุระ น้ำตก และโคมไฟอบอุ่นให้ละมุนที่สุด!',
    recommendedWeather: 'dawn',
  },
  {
    id: 'aurora-crystal',
    title: 'Aurora Crystal Keep',
    thaiTitle: 'หอคอยคริสตัลใต้แสงเหนือ',
    prompt: 'สร้างป้อมหอคอยสูงเด่น ต้นไม้เรืองแสง และแสงไฟสีฟ้า-ม่วงใต้แสงเหนือ',
    recommendedWeather: 'aurora',
  },
  {
    id: 'storm-lighthouse',
    title: 'Storm Lighthouse Fortress',
    thaiTitle: 'ป้อมประภาคารฝ่าพายุ',
    prompt: 'สร้างป้อมปราการหินและหอสังเกตการณ์ที่ส่องแสงสว่างไสวกลางพายุฝนฟ้าคะนอง',
    recommendedWeather: 'storm',
  },
  {
    id: 'sky-harbor',
    title: 'Sky Merchant Harbor',
    thaiTitle: 'ท่าเรือเหาะแห่งท้องฟ้า',
    prompt: 'สร้างเมืองการค้า กังหันลม เรือเหาะ และบอลลูนที่คึกคักยามอาทิตย์อัสดง',
    recommendedWeather: 'sunset',
  },
  {
    id: 'winter-bell',
    title: 'Winter Bell Sanctuary',
    thaiTitle: 'วิหารระฆังกลางหิมะ',
    prompt: 'สร้างหมู่บ้านกลางหิมะ ป่าต้นสน และตะเกียงทองอุ่นใจใต้ฟ้าหนาว',
    recommendedWeather: 'snow',
  },
  {
    id: 'starlight-obs',
    title: 'Starlight Observatory',
    thaiTitle: 'หอดูดาวคืนจันทร์เพ็ญ',
    prompt: 'สร้างหอดูดาว หอคอยคู่ และคริสตัลเรืองแสงใต้คืนพระจันทร์เต็มดวง',
    recommendedWeather: 'moonlit',
  },
]

export const TOUR_SECONDS_PER_PLAYER = 12

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const len = 6
  const bytes = new Uint8Array(len)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  let out = 'SKY'
  for (let i = 0; i < len; i++) {
    out += chars[bytes[i] % chars.length]
  }
  return out
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12)
}

export function createBlitzStarterSnapshot(title: string, weather: BlitzTheme['recommendedWeather']): WorldSnapshot {
  return {
    meta: {
      title,
      weather,
      template: 'starter_keep',
      description: 'Sky Blitz Arena Entry',
    },
    islands: [
      { id: 1, name: title, altitude: 1240, district: 'Arena', radius: 6.4, x: 0, z: 0, seed: 303 },
    ],
    buildings: [
      { id: 1, island_id: 1, name: 'Arena Keep', type: 'keep', roof_color: 'red', occupied: 1, x: 0, z: -0.4, rot_y: 0, scale: 1.0 },
    ],
    decorations: [],
    residents: [
      { id: 1, building_id: 1, name: 'Builder', occupation: 'Architect', age: 26 },
    ],
    lanterns: [
      { id: 1, building_id: 1, island_id: 1, brightness: 0.9, active: 1, color: 'warm', x: null, z: null },
    ],
    routes: [],
    triggers: [],
  }
}

interface BotBlueprintStep {
  building?: Omit<BuildingRow, 'id' | 'island_id'>
  decoration?: Omit<DecorationRow, 'id' | 'island_id'>
  lantern?: Omit<LanternRow, 'id' | 'building_id' | 'island_id'>
}

const BOT_BLUEPRINTS: Record<'aurora' | 'fortress' | 'sakura', { name: string; roof: string; steps: BotBlueprintStep[] }> = {
  aurora: {
    name: 'Archmage Lira (Bot)',
    roof: 'purple',
    steps: [
      { building: { name: 'Astral Spire', type: 'tower', roof_color: 'purple', occupied: 1, x: -3.2, z: -1.6, rot_y: 0.4, scale: 1.0 } },
      { decoration: { kind: 'glow_tree', color: 'cyan', x: 2.8, z: -2.2, y_offset: 0, rot_y: 0.2, scale: 1.1 } },
      { building: { name: 'Star Dome', type: 'observatory', roof_color: 'blue', occupied: 1, x: 3.1, z: 1.4, rot_y: -0.5, scale: 1.0 } },
      { decoration: { kind: 'crystal_cluster', color: 'cyan', x: -2.4, z: 2.8, y_offset: 0, rot_y: 0.8, scale: 1.15 } },
      { lantern: { brightness: 1.0, active: 1, color: 'cyan', x: 0.2, z: 3.5 } },
      { decoration: { kind: 'fireflies', color: 'cyan', x: 0, z: 0, y_offset: 4.5, rot_y: 0, scale: 1.1 } },
      { building: { name: 'East Spire', type: 'tower', roof_color: 'purple', occupied: 1, x: 3.5, z: -2.4, rot_y: -0.8, scale: 0.95 } },
      { decoration: { kind: 'airship', color: 'cyan', x: -4.2, z: 0.8, y_offset: 5.5, rot_y: 0.6, scale: 1.0 } },
      { decoration: { kind: 'magic_fountain', color: 'purple', x: 0, z: 2.5, y_offset: 0, rot_y: 0, scale: 1.0 } },
      { decoration: { kind: 'glow_tree', color: 'purple', x: -3.6, z: 1.9, y_offset: 0, rot_y: 1.1, scale: 1.0 } },
    ],
  },
  fortress: {
    name: 'Master Stonewright (Bot)',
    roof: 'slate',
    steps: [
      { building: { name: 'North Bastion', type: 'tower', roof_color: 'slate', occupied: 1, x: -3.4, z: -2.6, rot_y: 0.5, scale: 1.0 } },
      { building: { name: 'South Bastion', type: 'tower', roof_color: 'slate', occupied: 1, x: 3.4, z: -2.6, rot_y: -0.5, scale: 1.0 } },
      { building: { name: 'Iron Gatehouse', type: 'gatehouse', roof_color: 'gold', occupied: 1, x: 0, z: 3.4, rot_y: 0, scale: 1.0 } },
      { decoration: { kind: 'torch_brazier', color: 'warm', x: -1.8, z: 3.0, y_offset: 0, rot_y: 0, scale: 1.0 } },
      { building: { name: 'Sky Windmill', type: 'windmill', roof_color: 'brown', occupied: 1, x: -3.2, z: 2.2, rot_y: 0.8, scale: 1.0 } },
      { building: { name: 'Grand Hall', type: 'hall', roof_color: 'red', occupied: 1, x: 2.9, z: 1.8, rot_y: -0.6, scale: 0.95 } },
      { decoration: { kind: 'banner_pole', color: 'gold', x: 1.8, z: 3.0, y_offset: 0, rot_y: 0, scale: 1.05 } },
      { lantern: { brightness: 1.0, active: 1, color: 'gold', x: -2.6, z: 0 } },
      { decoration: { kind: 'pine_tree', color: 'green', x: -4.1, z: -0.2, y_offset: 0, rot_y: 0, scale: 1.1 } },
      { decoration: { kind: 'statue', color: 'cream', x: 0, z: 1.5, y_offset: 0, rot_y: 0, scale: 1.0 } },
    ],
  },
  sakura: {
    name: 'Sakura Weaver (Bot)',
    roof: 'pink',
    steps: [
      { decoration: { kind: 'sakura_tree', color: 'pink', x: -3.1, z: 1.8, y_offset: 0, rot_y: 0.3, scale: 1.15 } },
      { decoration: { kind: 'waterfall', color: 'cyan', x: 5.2, z: 0.2, y_offset: 0, rot_y: 1.5, scale: 1.0 } },
      { building: { name: 'Blossom Cottage', type: 'cottage', roof_color: 'pink', occupied: 1, x: -2.8, z: -2.1, rot_y: 0.7, scale: 1.0 } },
      { decoration: { kind: 'sakura_tree', color: 'pink', x: 3.0, z: -2.0, y_offset: 0, rot_y: 1.4, scale: 1.1 } },
      { decoration: { kind: 'magic_fountain', color: 'pink', x: 0.1, z: 2.6, y_offset: 0, rot_y: 0, scale: 1.0 } },
      { building: { name: 'Tea Pavilion', type: 'hall', roof_color: 'cream', occupied: 1, x: 2.9, z: 2.0, rot_y: -0.7, scale: 0.95 } },
      { decoration: { kind: 'hot_air_balloon', color: 'pink', x: -3.8, z: -1.8, y_offset: 5.2, rot_y: 0, scale: 1.0 } },
      { decoration: { kind: 'flower_garden', color: 'pink', x: -1.5, z: 3.1, y_offset: 0, rot_y: 0, scale: 1.1 } },
      { lantern: { brightness: 0.95, active: 1, color: 'pink', x: 1.9, z: 3.1 } },
      { decoration: { kind: 'birds', color: 'white', x: 0, z: 0, y_offset: 7.5, rot_y: 0, scale: 1.0 } },
    ],
  },
}

/** Pure helper to advance a bot player's castle by 1 build step (great for unit tests too!) */
export function applyBotBuildStep(player: BlitzPlayer, stepIndex: number): BlitzPlayer {
  const style = player.botStyle ?? 'aurora'
  const bp = BOT_BLUEPRINTS[style]
  if (!bp || stepIndex >= bp.steps.length) return player
  const step = bp.steps[stepIndex]
  const nextSnap: WorldSnapshot = {
    ...player.snapshot,
    buildings: [...player.snapshot.buildings],
    decorations: [...player.snapshot.decorations],
    lanterns: [...player.snapshot.lanterns],
  }
  if (step.building) {
    const id = nextSnap.buildings.length + 1
    nextSnap.buildings.push({ id, island_id: 1, ...step.building })
  }
  if (step.decoration) {
    const id = nextSnap.decorations.length + 1
    nextSnap.decorations.push({ id, island_id: 1, ...step.decoration })
  }
  if (step.lantern) {
    const id = nextSnap.lanterns.length + 1
    nextSnap.lanterns.push({ id, building_id: null, island_id: 1, ...step.lantern })
  }
  return {
    ...player,
    snapshot: nextSnap,
    revision: player.revision + 1,
    buildingCount: nextSnap.buildings.length,
    decorationCount: nextSnap.decorations.length,
  }
}

export function createBotPlayers(theme: BlitzTheme, count = 3): BlitzPlayer[] {
  const styles: Array<'aurora' | 'fortress' | 'sakura'> = ['aurora', 'fortress', 'sakura']
  return styles.slice(0, count).map((style, idx) => {
    const bp = BOT_BLUEPRINTS[style]
    const snap = createBlitzStarterSnapshot(bp.name.replace(' (Bot)', ''), theme.recommendedWeather)
    snap.buildings[0].roof_color = bp.roof
    snap.islands[0].seed = 400 + idx * 77
    return {
      id: `bot_${style}`,
      name: bp.name,
      isBot: true,
      isHost: false,
      botStyle: style,
      snapshot: snap,
      revision: 1,
      buildingCount: snap.buildings.length,
      decorationCount: snap.decorations.length,
      votes: 0,
      lastEmote: null,
    }
  })
}

export type BlitzPacket =
  | { type: 'hello'; player: BlitzPlayer }
  | { type: 'snapshot'; playerId: string; snapshot: WorldSnapshot; revision: number }
  | {
      type: 'phase'
      senderId?: string
      phase: BlitzPhase
      remainingSec: number
      tourIndex: number
      tourRemainingSec: number
      themeId: string
      durationSec: number
    }
  | { type: 'vote'; voterId: string; targetId: string; stars: number }
  | { type: 'emote'; playerId: string; icon: string; ts: number }
  | { type: 'leave'; playerId: string }

function isSafeBlitzSnapshot(snap: unknown): snap is WorldSnapshot {
  if (!snap || typeof snap !== 'object') return false
  const s = snap as Partial<WorldSnapshot>
  if (!s.meta || typeof s.meta !== 'object') return false
  if (!Array.isArray(s.islands) || s.islands.length > 12) return false
  if (!Array.isArray(s.buildings) || s.buildings.length > 60) return false
  if (!Array.isArray(s.decorations) || s.decorations.length > 120) return false
  if (!Array.isArray(s.lanterns) || s.lanterns.length > 80) return false
  if (s.residents !== undefined && (!Array.isArray(s.residents) || s.residents.length > 120)) return false
  if (s.routes !== undefined && (!Array.isArray(s.routes) || s.routes.length > 40)) return false
  return true
}

const VALID_BLITZ_PHASES: ReadonlySet<BlitzPhase> = new Set(['lobby', 'building', 'touring', 'results'])

export interface BlitzControllerOptions {
  roomCode: string
  selfId: string
  selfName: string
  initialSnapshot: WorldSnapshot
  theme?: BlitzTheme
  durationSec?: number
  botsEnabled?: boolean
  supabaseClient?: SupabaseClient | null
  broadcastChannelFactory?: (name: string) => BroadcastChannel
  onStateChange: (state: BlitzRoomState) => void
}

export class SkyBlitzController {
  private state: BlitzRoomState
  private selfId: string
  private onStateChange: (state: BlitzRoomState) => void
  private bc: BroadcastChannel | null = null
  private supabaseClient: SupabaseClient | null = null
  private supaChannel: ReturnType<SupabaseClient['channel']> | null = null
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private botStepCounters = new Map<string, number>()
  private botCooldownTicks = new Map<string, number>()
  private voteLedger = new Map<string, Map<string, number>>() // voterId -> (targetId -> stars)
  private lastBroadcastAt = 0
  private disposed = false

  constructor(opts: BlitzControllerOptions) {
    const theme = opts.theme ?? BLITZ_THEMES[0]
    const durationSec = opts.durationSec ?? 180
    const botsEnabled = opts.botsEnabled ?? true
    this.selfId = opts.selfId
    this.onStateChange = opts.onStateChange

    const selfPlayer: BlitzPlayer = {
      id: opts.selfId,
      name: opts.selfName,
      isBot: false,
      isHost: true,
      snapshot: opts.initialSnapshot,
      revision: 1,
      buildingCount: opts.initialSnapshot.buildings.length,
      decorationCount: opts.initialSnapshot.decorations.length,
      votes: 0,
      lastEmote: null,
    }

    const players: BlitzPlayer[] = [selfPlayer]
    if (botsEnabled) {
      players.push(...createBotPlayers(theme, 3))
    }

    this.state = {
      roomCode: sanitizeRoomCode(opts.roomCode) || generateRoomCode(),
      transportMode: opts.supabaseClient ? 'supabase' : 'local_broadcast',
      phase: 'lobby',
      theme,
      durationSec,
      remainingSec: durationSec,
      tourIndex: 0,
      tourRemainingSec: TOUR_SECONDS_PER_PLAYER,
      botsEnabled,
      players,
      myVotes: {},
    }

    this.connectTransport(opts.supabaseClient ?? null, opts.broadcastChannelFactory)
    this.emit()
  }

  private connectTransport(
    supabaseClient: SupabaseClient | null,
    bcFactory?: (name: string) => BroadcastChannel,
  ) {
    const channelName = `cac-blitz:${this.state.roomCode}`
    if (supabaseClient) {
      this.supabaseClient = supabaseClient
      this.supaChannel = supabaseClient
        .channel(channelName, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'blitz' }, ({ payload }) => {
          this.handlePacket(payload as BlitzPacket)
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            const me = this.getSelfPlayer()
            if (me) this.sendPacket({ type: 'hello', player: me })
          }
        })
      return
    }

    if (bcFactory) {
      this.bc = bcFactory(channelName)
    } else if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(channelName)
    }

    if (this.bc) {
      this.bc.onmessage = (ev: MessageEvent<BlitzPacket>) => {
        this.handlePacket(ev.data)
      }
      const me = this.getSelfPlayer()
      if (me) this.sendPacket({ type: 'hello', player: me })
    }
  }

  private sendPacket(packet: BlitzPacket) {
    if (this.disposed) return
    if (this.supaChannel) {
      void this.supaChannel.send({ type: 'broadcast', event: 'blitz', payload: packet })
    } else if (this.bc) {
      try {
        this.bc.postMessage(packet)
      } catch {
        // ignore closed channel
      }
    }
  }

  getState(): BlitzRoomState {
    return this.state
  }

  getSelfPlayer(): BlitzPlayer | undefined {
    return this.state.players.find((p) => p.id === this.selfId)
  }

  private emit() {
    if (this.disposed) return
    this.onStateChange({
      ...this.state,
      players: this.state.players.map((p) => ({ ...p })),
      myVotes: { ...this.state.myVotes },
    })
  }

  private recomputeVotes() {
    const totals = new Map<string, number>()
    for (const perVoter of this.voteLedger.values()) {
      for (const [targetId, stars] of perVoter.entries()) {
        totals.set(targetId, (totals.get(targetId) ?? 0) + stars)
      }
    }
    this.state.players = this.state.players.map((p) => ({
      ...p,
      votes: totals.get(p.id) ?? 0,
    }))
  }

  private initBotSchedule(resetExisting: boolean) {
    const baseCooldownByStyle: Record<string, number> = { aurora: 5, fortress: 7, sakura: 9 }
    if (resetExisting) {
      this.botStepCounters.clear()
      this.botCooldownTicks.clear()
    }
    for (const p of this.state.players) {
      if (!p.isBot) continue
      if (resetExisting || !this.botStepCounters.has(p.id)) {
        this.botStepCounters.set(p.id, 0)
      }
      if (resetExisting || !this.botCooldownTicks.has(p.id)) {
        this.botCooldownTicks.set(p.id, baseCooldownByStyle[p.botStyle ?? 'aurora'] ?? 5)
      }
    }
  }

  private applyBotVotes() {
    // Deterministic bot votes based on rivals' building + decoration richness (runs identically on host & guests)
    for (const bot of this.state.players.filter((p) => p.isBot)) {
      const others = this.state.players.filter((p) => p.id !== bot.id)
      const map = this.voteLedger.get(bot.id) ?? new Map<string, number>()
      for (const target of others) {
        const richness = target.buildingCount * 2 + target.decorationCount
        const stars = richness >= 10 ? 3 : richness >= 5 ? 2 : 1
        map.set(target.id, stars)
      }
      this.voteLedger.set(bot.id, map)
    }
    this.recomputeVotes()
  }

  private clampTourIndexAfterRosterChange() {
    if (this.state.phase !== 'touring') return
    if (this.state.players.length === 0) {
      this.stopTickLoop()
      return
    }
    if (this.state.tourIndex >= this.state.players.length) {
      if (this.getSelfPlayer()?.isHost) {
        this.enterResultsPhase()
      } else {
        this.state.tourIndex = this.state.players.length - 1
      }
    }
  }

  private handlePacket(pkt: BlitzPacket) {
    if (this.disposed) return
    if (!pkt || typeof pkt !== 'object') return
    switch (pkt.type) {
      case 'hello': {
        if (!pkt.player || typeof pkt.player.id !== 'string' || !pkt.player.id.trim() || pkt.player.id === this.selfId) return
        const playerId = pkt.player.id.slice(0, 64)
        const exists = this.state.players.some((p) => p.id === playerId)
        if (!exists && this.state.players.length < 8) {
          // Peers are untrusted: sanitize name, strip bot/host/vote claims, validate snapshot shape
          const safeName = String(pkt.player.name ?? '').trim().slice(0, 24) || 'Sky Architect'
          const safeSnap = isSafeBlitzSnapshot(pkt.player.snapshot)
            ? pkt.player.snapshot
            : createBlitzStarterSnapshot(safeName, this.state.theme.recommendedWeather)
          // Drop a bot if room grows beyond 4 with real players
          if (this.state.players.length >= 4) {
            const botIdx = this.state.players.findIndex((p) => p.isBot)
            if (botIdx >= 0) this.state.players.splice(botIdx, 1)
          }
          const safeRev = typeof pkt.player.revision === 'number' && Number.isFinite(pkt.player.revision) ? Math.max(1, Math.floor(pkt.player.revision)) : 1
          this.state.players.push({
            id: playerId,
            name: safeName,
            isBot: false,
            isHost: false,
            snapshot: safeSnap,
            revision: safeRev,
            buildingCount: safeSnap.buildings.length,
            decorationCount: safeSnap.decorations.length,
            votes: 0,
            lastEmote: null,
          })
          this.clampTourIndexAfterRosterChange()
          // Reply with our hello + current phase so the newcomer syncs immediately
          const me = this.getSelfPlayer()
          if (me) this.sendPacket({ type: 'hello', player: me })
          if (this.state.phase !== 'lobby' && me?.isHost) {
            this.broadcastPhase()
          }
          this.emit()
        }
        break
      }
      case 'snapshot': {
        if (typeof pkt.playerId !== 'string' || pkt.playerId === this.selfId) return
        if (!isSafeBlitzSnapshot(pkt.snapshot)) return
        const target = this.state.players.find((p) => p.id === pkt.playerId && !p.isBot)
        if (!target) return
        const rev = typeof pkt.revision === 'number' && Number.isFinite(pkt.revision) ? Math.floor(pkt.revision) : target.revision + 1
        if (rev <= target.revision) return
        target.snapshot = pkt.snapshot
        target.revision = rev
        target.buildingCount = pkt.snapshot.buildings.length
        target.decorationCount = pkt.snapshot.decorations.length
        this.emit()
        break
      }
      case 'phase': {
        if (!VALID_BLITZ_PHASES.has(pkt.phase)) return
        if (typeof pkt.senderId !== 'string' || pkt.senderId === this.selfId) return
        const sender = this.state.players.find((p) => p.id === pkt.senderId && !p.isBot)
        if (!sender) return
        const me = this.getSelfPlayer()
        // Only allow a peer to take host authority while we are still in lobby;
        // once a match is running, ignore phase packets from non-hosts or when we are the active host.
        if (this.state.phase === 'lobby') {
          if (me) me.isHost = false
          for (const p of this.state.players) p.isHost = p.id === sender.id
        } else if (me?.isHost || !sender.isHost) {
          return
        }

        const theme = BLITZ_THEMES.find((t) => t.id === pkt.themeId) ?? this.state.theme
        const safeDuration =
          typeof pkt.durationSec === 'number' && Number.isFinite(pkt.durationSec)
            ? Math.max(10, Math.min(1200, Math.round(pkt.durationSec)))
            : this.state.durationSec
        const safeRemaining =
          typeof pkt.remainingSec === 'number' && Number.isFinite(pkt.remainingSec)
            ? Math.max(0, Math.min(safeDuration, Math.round(pkt.remainingSec)))
            : this.state.remainingSec
        const safeTourIdx =
          typeof pkt.tourIndex === 'number' && Number.isFinite(pkt.tourIndex)
            ? Math.max(0, Math.min(Math.max(0, this.state.players.length - 1), Math.floor(pkt.tourIndex)))
            : 0
        const safeTourRem =
          typeof pkt.tourRemainingSec === 'number' && Number.isFinite(pkt.tourRemainingSec)
            ? Math.max(0, Math.min(60, Math.round(pkt.tourRemainingSec)))
            : TOUR_SECONDS_PER_PLAYER

        const prevPhase = this.state.phase
        this.state.theme = theme
        this.state.durationSec = safeDuration
        this.state.phase = pkt.phase
        this.state.remainingSec = safeRemaining
        this.state.tourIndex = safeTourIdx
        this.state.tourRemainingSec = safeTourRem
        if (prevPhase === 'lobby' && pkt.phase === 'building') {
          this.voteLedger.clear()
          this.state.myVotes = {}
          for (const p of this.state.players) p.votes = 0
          this.initBotSchedule(true)
        }
        if (pkt.phase === 'results') {
          this.applyBotVotes()
          this.stopTickLoop()
        } else if (pkt.phase === 'lobby') {
          this.stopTickLoop()
        } else if ((pkt.phase === 'building' || pkt.phase === 'touring') && !this.tickTimer) {
          this.initBotSchedule(false)
          this.startTickLoop()
        }
        this.emit()
        break
      }
      case 'vote': {
        if (this.state.phase === 'results' || this.state.phase === 'lobby') return
        if (
          typeof pkt.voterId !== 'string' ||
          typeof pkt.targetId !== 'string' ||
          pkt.voterId === pkt.targetId ||
          pkt.voterId === this.selfId
        ) {
          return
        }
        if (typeof pkt.stars !== 'number' || !Number.isFinite(pkt.stars)) return
        // Only remote human players in the room may broadcast votes, and only for players in the room
        const voter = this.state.players.find((p) => p.id === pkt.voterId && !p.isBot)
        const target = this.state.players.find((p) => p.id === pkt.targetId)
        if (!voter || !target) return
        const clamped = Math.max(1, Math.min(3, Math.round(pkt.stars)))
        const map = this.voteLedger.get(pkt.voterId) ?? new Map<string, number>()
        map.set(pkt.targetId, clamped)
        this.voteLedger.set(pkt.voterId, map)
        this.recomputeVotes()
        this.emit()
        break
      }
      case 'emote': {
        if (typeof pkt.playerId !== 'string' || pkt.playerId === this.selfId) return
        const target = this.state.players.find((p) => p.id === pkt.playerId && !p.isBot)
        if (target) {
          const safeTs = typeof pkt.ts === 'number' && Number.isFinite(pkt.ts) ? pkt.ts : Date.now()
          target.lastEmote = { icon: String(pkt.icon ?? '').slice(0, 8), ts: safeTs }
          this.emit()
        }
        break
      }
      case 'leave': {
        if (typeof pkt.playerId !== 'string' || pkt.playerId === this.selfId) return
        const departing = this.state.players.find((p) => p.id === pkt.playerId)
        this.state.players = this.state.players.filter((p) => p.id !== pkt.playerId)
        if (departing?.isHost) {
          const remainingHumans = this.state.players
            .filter((p) => !p.isBot)
            .sort((a, b) => a.id.localeCompare(b.id))
          const nextHost = remainingHumans[0]
          for (const p of this.state.players) {
            p.isHost = Boolean(nextHost && p.id === nextHost.id)
          }
          if (nextHost && nextHost.id === this.selfId) {
            this.initBotSchedule(false)
            if ((this.state.phase === 'building' || this.state.phase === 'touring') && !this.tickTimer) {
              this.startTickLoop()
            }
          }
        }
        this.clampTourIndexAfterRosterChange()
        this.emit()
        break
      }
    }
  }

  private broadcastPhase() {
    this.sendPacket({
      type: 'phase',
      senderId: this.selfId,
      phase: this.state.phase,
      remainingSec: this.state.remainingSec,
      tourIndex: this.state.tourIndex,
      tourRemainingSec: this.state.tourRemainingSec,
      themeId: this.state.theme.id,
      durationSec: this.state.durationSec,
    })
  }

  setConfig(cfg: { theme?: BlitzTheme; durationSec?: number; botsEnabled?: boolean }) {
    if (this.state.phase !== 'lobby') return
    if (cfg.theme) this.state.theme = cfg.theme
    if (cfg.durationSec) {
      this.state.durationSec = cfg.durationSec
      this.state.remainingSec = cfg.durationSec
    }
    if (typeof cfg.botsEnabled === 'boolean') {
      this.state.botsEnabled = cfg.botsEnabled
      const humans = this.state.players.filter((p) => !p.isBot)
      if (cfg.botsEnabled) {
        const needed = Math.max(0, 4 - humans.length)
        this.state.players = [...humans, ...createBotPlayers(this.state.theme, needed)]
      } else {
        this.state.players = humans
      }
    } else if (cfg.theme && this.state.botsEnabled) {
      const humans = this.state.players.filter((p) => !p.isBot)
      const needed = Math.max(0, 4 - humans.length)
      this.state.players = [...humans, ...createBotPlayers(this.state.theme, needed)]
    }
    this.emit()
  }

  startMatch() {
    if (this.state.phase !== 'lobby') return
    this.voteLedger.clear()
    this.state.myVotes = {}
    this.state.phase = 'building'
    this.state.remainingSec = this.state.durationSec
    this.state.tourIndex = 0
    this.state.tourRemainingSec = TOUR_SECONDS_PER_PLAYER
    for (const p of this.state.players) {
      p.isHost = p.id === this.selfId
      p.votes = 0
    }
    this.initBotSchedule(true)
    this.broadcastPhase()
    this.startTickLoop()
    this.emit()
  }

  /** Allow quick transition from building -> touring (host only) */
  finishBuildingNow() {
    if (this.state.phase !== 'building') return
    if (!this.getSelfPlayer()?.isHost) return
    this.enterTouringPhase()
  }

  private enterTouringPhase() {
    this.state.phase = 'touring'
    this.state.remainingSec = 0
    this.state.tourIndex = 0
    this.state.tourRemainingSec = TOUR_SECONDS_PER_PLAYER
    this.broadcastPhase()
    this.emit()
  }

  /** Advance tour target manually or automatically (host only) */
  advanceTourStep() {
    if (this.state.phase !== 'touring') return
    if (!this.getSelfPlayer()?.isHost) return
    if (this.state.tourIndex + 1 < this.state.players.length) {
      this.state.tourIndex += 1
      this.state.tourRemainingSec = TOUR_SECONDS_PER_PLAYER
      this.broadcastPhase()
      this.emit()
    } else {
      this.enterResultsPhase()
    }
  }

  private enterResultsPhase() {
    this.applyBotVotes()
    this.state.phase = 'results'
    this.stopTickLoop()
    this.broadcastPhase()
    this.emit()
  }

  private startTickLoop() {
    if (this.disposed) return
    this.stopTickLoop()
    this.tickTimer = setInterval(() => this.tickOneSecond(), 1000)
  }

  private stopTickLoop() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer)
      this.tickTimer = null
    }
  }

  /** Exposed for deterministic unit testing */
  tickOneSecond() {
    if (this.disposed) return
    const amHost = this.getSelfPlayer()?.isHost ?? true
    if (this.state.phase === 'building') {
      this.state.remainingSec = Math.max(0, this.state.remainingSec - 1)

      // Advance deterministic AI bots on all clients so guests see live bot builds and matching scores
      let botsUpdated = false
      this.state.players = this.state.players.map((p) => {
        if (!p.isBot) return p
        const cd = (this.botCooldownTicks.get(p.id) ?? 5) - 1
        if (cd <= 0) {
          const step = this.botStepCounters.get(p.id) ?? 0
          const next = applyBotBuildStep(p, step)
          this.botStepCounters.set(p.id, step + 1)
          this.botCooldownTicks.set(p.id, 4 + (step % 3))
          if (next.revision !== p.revision) botsUpdated = true
          return next
        }
        this.botCooldownTicks.set(p.id, cd)
        return p
      })

      // Only the match host triggers authoritative phase transitions
      if (amHost && this.state.remainingSec <= 0) {
        this.enterTouringPhase()
        return
      }
      if (botsUpdated || this.state.remainingSec % 1 === 0) {
        this.emit()
      }
    } else if (this.state.phase === 'touring') {
      this.state.tourRemainingSec = Math.max(0, this.state.tourRemainingSec - 1)
      if (amHost && this.state.tourRemainingSec <= 0) {
        this.advanceTourStep()
        return
      }
      this.emit()
    }
  }

  /** Update local player's snapshot and broadcast throttled diff to room */
  updateSelfSnapshot(snapshot: WorldSnapshot, force = false) {
    const me = this.getSelfPlayer()
    if (!me) return
    me.snapshot = snapshot
    me.revision += 1
    me.buildingCount = snapshot.buildings.length
    me.decorationCount = snapshot.decorations.length

    const now = Date.now()
    if (force || now - this.lastBroadcastAt >= 1200) {
      this.lastBroadcastAt = now
      this.sendPacket({
        type: 'snapshot',
        playerId: this.selfId,
        snapshot,
        revision: me.revision,
      })
    }
    this.emit()
  }

  castVote(targetPlayerId: string, stars: number): boolean {
    if (targetPlayerId === this.selfId) return false
    const clamped = Math.max(1, Math.min(3, Math.round(stars)))
    const map = this.voteLedger.get(this.selfId) ?? new Map<string, number>()
    map.set(targetPlayerId, clamped)
    this.voteLedger.set(this.selfId, map)
    this.state.myVotes[targetPlayerId] = clamped
    this.recomputeVotes()
    this.sendPacket({ type: 'vote', voterId: this.selfId, targetId: targetPlayerId, stars: clamped })
    this.emit()
    return true
  }

  sendEmote(icon: string) {
    const ts = Date.now()
    const me = this.getSelfPlayer()
    if (me) me.lastEmote = { icon, ts }
    this.sendPacket({ type: 'emote', playerId: this.selfId, icon, ts })
    this.emit()
  }

  markRewardClaimed(stardustAwarded: number) {
    this.state.rewardClaimed = true
    this.state.stardustAwarded = stardustAwarded
    this.emit()
  }

  getRankedPlayers(): BlitzPlayer[] {
    return [...this.state.players].sort((a, b) => {
      if (b.votes !== a.votes) return b.votes - a.votes
      const scoreA = a.buildingCount * 2 + a.decorationCount
      const scoreB = b.buildingCount * 2 + b.decorationCount
      return scoreB - scoreA
    })
  }

  dispose() {
    if (this.disposed) return
    this.stopTickLoop()
    // Broadcast leave BEFORE marking disposed so peers receive the disconnect packet
    this.sendPacket({ type: 'leave', playerId: this.selfId })
    this.disposed = true
    if (this.bc) {
      this.bc.close()
      this.bc = null
    }
    if (this.supaChannel) {
      if (this.supabaseClient) {
        void this.supabaseClient.removeChannel(this.supaChannel)
      } else {
        void this.supaChannel.unsubscribe()
      }
      this.supaChannel = null
      this.supabaseClient = null
    }
  }
}
