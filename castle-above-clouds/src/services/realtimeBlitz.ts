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
  | { type: 'phase'; phase: BlitzPhase; remainingSec: number; tourIndex: number; tourRemainingSec: number; themeId: string; durationSec: number }
  | { type: 'vote'; voterId: string; targetId: string; stars: number }
  | { type: 'emote'; playerId: string; icon: string; ts: number }
  | { type: 'leave'; playerId: string }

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

  private handlePacket(pkt: BlitzPacket) {
    if (!pkt || typeof pkt !== 'object') return
    switch (pkt.type) {
      case 'hello': {
        if (!pkt.player || typeof pkt.player.id !== 'string' || pkt.player.id === this.selfId) return
        const exists = this.state.players.some((p) => p.id === pkt.player.id)
        if (!exists && this.state.players.length < 8) {
          // Peers are untrusted: keep names short enough for the HUD and labels
          pkt.player.name = String(pkt.player.name ?? '').slice(0, 24) || 'Sky Architect'
          // Drop a bot if room grows beyond 4 with real players
          if (this.state.players.length >= 4) {
            const botIdx = this.state.players.findIndex((p) => p.isBot)
            if (botIdx >= 0) this.state.players.splice(botIdx, 1)
          }
          this.state.players.push({ ...pkt.player, isHost: false })
          // Reply with our hello + current phase so the newcomer syncs immediately
          const me = this.getSelfPlayer()
          if (me) this.sendPacket({ type: 'hello', player: me })
          if (this.state.phase !== 'lobby') {
            this.broadcastPhase()
          }
          this.emit()
        }
        break
      }
      case 'snapshot': {
        if (pkt.playerId === this.selfId) return
        const target = this.state.players.find((p) => p.id === pkt.playerId)
        if (target) {
          target.snapshot = pkt.snapshot
          target.revision = pkt.revision
          target.buildingCount = pkt.snapshot.buildings.length
          target.decorationCount = pkt.snapshot.decorations.length
          this.emit()
        }
        break
      }
      case 'phase': {
        const theme = BLITZ_THEMES.find((t) => t.id === pkt.themeId) ?? this.state.theme
        this.state.theme = theme
        this.state.durationSec = pkt.durationSec
        this.state.phase = pkt.phase
        this.state.remainingSec = pkt.remainingSec
        this.state.tourIndex = pkt.tourIndex
        this.state.tourRemainingSec = pkt.tourRemainingSec
        if (pkt.phase === 'building' && !this.tickTimer) {
          this.startTickLoop()
        }
        this.emit()
        break
      }
      case 'vote': {
        if (pkt.voterId === pkt.targetId) return
        // Only players who joined the room may vote, and only for players in it
        const known = (id: string) => this.state.players.some((p) => p.id === id)
        if (!known(pkt.voterId) || !known(pkt.targetId)) return
        const clamped = Math.max(1, Math.min(3, Math.round(pkt.stars)))
        const map = this.voteLedger.get(pkt.voterId) ?? new Map<string, number>()
        map.set(pkt.targetId, clamped)
        this.voteLedger.set(pkt.voterId, map)
        this.recomputeVotes()
        this.emit()
        break
      }
      case 'emote': {
        const target = this.state.players.find((p) => p.id === pkt.playerId)
        if (target) {
          target.lastEmote = { icon: String(pkt.icon ?? '').slice(0, 8), ts: pkt.ts }
          this.emit()
        }
        break
      }
      case 'leave': {
        this.state.players = this.state.players.filter((p) => p.id !== pkt.playerId)
        this.emit()
        break
      }
    }
  }

  private broadcastPhase() {
    this.sendPacket({
      type: 'phase',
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
    this.botStepCounters.clear()
    this.botCooldownTicks.clear()
    this.state.players.forEach((p, idx) => {
      p.votes = 0
      if (p.isBot) {
        this.botStepCounters.set(p.id, 0)
        this.botCooldownTicks.set(p.id, 3 + idx * 2)
      }
    })
    this.broadcastPhase()
    this.startTickLoop()
    this.emit()
  }

  /** Allow quick transition from building -> touring (for host testing or when everyone finishes early) */
  finishBuildingNow() {
    if (this.state.phase !== 'building') return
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

  /** Advance tour target manually or automatically */
  advanceTourStep() {
    if (this.state.phase !== 'touring') return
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
    // Bots cast fair votes based on rivals' building + decoration richness (never self)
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
    this.state.phase = 'results'
    this.stopTickLoop()
    this.broadcastPhase()
    this.emit()
  }

  private startTickLoop() {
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
    if (this.state.phase === 'building') {
      this.state.remainingSec = Math.max(0, this.state.remainingSec - 1)

      // Advance AI Bots incrementally every 4-6 seconds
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

      if (this.state.remainingSec <= 0) {
        this.enterTouringPhase()
        return
      }
      if (botsUpdated || this.state.remainingSec % 1 === 0) {
        this.emit()
      }
    } else if (this.state.phase === 'touring') {
      this.state.tourRemainingSec = Math.max(0, this.state.tourRemainingSec - 1)
      if (this.state.tourRemainingSec <= 0) {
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
    this.disposed = true
    this.stopTickLoop()
    this.sendPacket({ type: 'leave', playerId: this.selfId })
    if (this.bc) {
      this.bc.close()
      this.bc = null
    }
    if (this.supaChannel) {
      void this.supaChannel.unsubscribe()
      this.supaChannel = null
    }
  }
}
