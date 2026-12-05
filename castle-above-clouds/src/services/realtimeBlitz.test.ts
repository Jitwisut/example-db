import { describe, expect, it } from 'vitest'
import type { BlitzRoomState } from '../sql/types'
import {
  BLITZ_THEMES,
  SkyBlitzController,
  applyBotBuildStep,
  createBlitzStarterSnapshot,
  createBotPlayers,
  generateRoomCode,
  sanitizeRoomCode,
} from './realtimeBlitz'

/** In-memory BroadcastChannel hub to test real-time cross-tab multiplayer sync deterministically */
function createMockBroadcastHub() {
  const channels = new Map<string, Set<{ onmessage: ((ev: MessageEvent) => void) | null }>>()

  return (name: string): BroadcastChannel => {
    const peer = {
      name,
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage(data: unknown) {
        const set = channels.get(name)
        if (!set) return
        for (const other of set) {
          if (other !== peer && other.onmessage) {
            other.onmessage({ data } as MessageEvent)
          }
        }
      },
      close() {
        channels.get(name)?.delete(peer)
      },
    }
    const set = channels.get(name) ?? new Set()
    set.add(peer)
    channels.set(name, set)
    return peer as unknown as BroadcastChannel
  }
}

describe('10-Minute Sky Blitz Realtime Controller & AI Bots', () => {
  it('advances bots incrementally and runs full lobby -> building -> touring -> results lifecycle', () => {
    const theme = BLITZ_THEMES[0]
    const bots = createBotPlayers(theme, 3)
    expect(bots).toHaveLength(3)

    const stepped = applyBotBuildStep(bots[0], 0)
    expect(stepped.revision).toBe(bots[0].revision + 1)
    expect(stepped.buildingCount + stepped.decorationCount).toBeGreaterThan(
      bots[0].buildingCount + bots[0].decorationCount,
    )

    let latest: BlitzRoomState | null = null
    const ctrl = new SkyBlitzController({
      roomCode: 'SKY777',
      selfId: 'player_1',
      selfName: 'Alice',
      initialSnapshot: createBlitzStarterSnapshot('Alice Keep', theme.recommendedWeather),
      theme,
      durationSec: 12,
      botsEnabled: true,
      broadcastChannelFactory: createMockBroadcastHub(),
      onStateChange: (s) => {
        latest = s
      },
    })

    expect(latest!.phase).toBe('lobby')
    expect(latest!.players).toHaveLength(4) // 1 human + 3 bots

    ctrl.startMatch()
    expect(latest!.phase).toBe('building')

    // Tick 12 seconds -> bots build pieces & timer enters touring
    for (let i = 0; i < 12; i++) ctrl.tickOneSecond()
    expect(latest!.phase).toBe('touring')
    const botAfter = latest!.players.find((p) => p.isBot)!
    expect(botAfter.revision).toBeGreaterThan(1)

    // Cannot vote for self, can vote for rival
    expect(ctrl.castVote('player_1', 3)).toBe(false)
    expect(ctrl.castVote(botAfter.id, 3)).toBe(true)

    // Advance through all 4 players in tour -> results phase with bot votes tallied
    for (let i = 0; i < 4; i++) ctrl.advanceTourStep()
    expect(latest!.phase).toBe('results')
    const ranked = ctrl.getRankedPlayers()
    expect(ranked[0].votes).toBeGreaterThan(0)
    ctrl.dispose()
  })

  it('syncs two browser tabs in real time over BroadcastChannel', () => {
    const factory = createMockBroadcastHub()
    const theme = BLITZ_THEMES[1]
    let stateA: BlitzRoomState | null = null
    let stateB: BlitzRoomState | null = null

    const tabA = new SkyBlitzController({
      roomCode: 'DUO123',
      selfId: 'tab_a',
      selfName: 'Host A',
      initialSnapshot: createBlitzStarterSnapshot('Host A', theme.recommendedWeather),
      theme,
      durationSec: 180,
      botsEnabled: false,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        stateA = s
      },
    })

    const tabB = new SkyBlitzController({
      roomCode: 'DUO123',
      selfId: 'tab_b',
      selfName: 'Guest B',
      initialSnapshot: createBlitzStarterSnapshot('Guest B', theme.recommendedWeather),
      theme,
      durationSec: 180,
      botsEnabled: false,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        stateB = s
      },
    })

    expect(stateA!.players.map((p) => p.id)).toContain('tab_b')
    expect(stateB!.players.map((p) => p.id)).toContain('tab_a')

    // Host starts -> Guest automatically enters building phase
    tabA.startMatch()
    expect(stateB!.phase).toBe('building')

    // Tab A places a building -> Tab B receives updated rival snapshot live
    const updatedSnap = createBlitzStarterSnapshot('Host A', theme.recommendedWeather)
    updatedSnap.buildings.push({
      id: 2,
      island_id: 1,
      name: 'Live Tower',
      type: 'tower',
      roof_color: 'cyan',
      occupied: 1,
      x: 2,
      z: 2,
      rot_y: 0,
      scale: 1,
    })
    tabA.updateSelfSnapshot(updatedSnap, true)
    const rivalInB = stateB!.players.find((p) => p.id === 'tab_a')
    expect(rivalInB?.buildingCount).toBe(2)

    tabA.dispose()
    tabB.dispose()
  })

  it('ignores votes forged by ids that never joined the room', () => {
    const factory = createMockBroadcastHub()
    const theme = BLITZ_THEMES[0]
    let state: BlitzRoomState | null = null
    const host = new SkyBlitzController({
      roomCode: 'SAFE01',
      selfId: 'host',
      selfName: 'Host',
      initialSnapshot: createBlitzStarterSnapshot('Host', theme.recommendedWeather),
      theme,
      durationSec: 180,
      botsEnabled: false,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        state = s
      },
    })
    host.startMatch()
    const attacker = factory('cac-blitz:SAFE01')
    for (let i = 0; i < 20; i++) {
      attacker.postMessage({ type: 'vote', voterId: `ghost_${i}`, targetId: 'host', stars: 3 })
    }
    attacker.postMessage({ type: 'hello', player: { id: 'long', name: 'x'.repeat(500), isBot: false } })
    expect(state!.players.find((p) => p.id === 'host')?.votes ?? 0).toBe(0)
    expect(state!.players.find((p) => p.id === 'long')?.name.length).toBeLessThanOrEqual(24)
    host.dispose()
  })

  it('generates 9-char high-entropy room codes preserved by sanitizeRoomCode', () => {
    const code = generateRoomCode()
    expect(code).toMatch(/^SKY[A-Z0-9]{6}$/)
    expect(sanitizeRoomCode(code.toLowerCase())).toBe(code)
  })
})
