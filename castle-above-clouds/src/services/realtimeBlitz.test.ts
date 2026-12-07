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

  it('notifies peers on dispose() and rejects spoofed self-leave, NaN votes, null snapshots, and guest phase hijacks', () => {
    const factory = createMockBroadcastHub()
    const theme = BLITZ_THEMES[0]
    let hostState: BlitzRoomState | null = null
    let guestState: BlitzRoomState | null = null

    const host = new SkyBlitzController({
      roomCode: 'GUARD1',
      selfId: 'host_1',
      selfName: 'Host',
      initialSnapshot: createBlitzStarterSnapshot('Host', theme.recommendedWeather),
      theme,
      durationSec: 120,
      botsEnabled: false,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        hostState = s
      },
    })
    const guest = new SkyBlitzController({
      roomCode: 'GUARD1',
      selfId: 'guest_1',
      selfName: 'Guest',
      initialSnapshot: createBlitzStarterSnapshot('Guest', theme.recommendedWeather),
      theme,
      durationSec: 120,
      botsEnabled: false,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        guestState = s
      },
    })

    host.startMatch()
    expect(hostState!.phase).toBe('building')
    expect(guestState!.phase).toBe('building')

    const attacker = factory('cac-blitz:GUARD1')
    // Spoofed self-kick leave must be ignored
    attacker.postMessage({ type: 'leave', playerId: 'host_1' })
    expect(hostState!.players.some((p) => p.id === 'host_1')).toBe(true)
    // NaN / Infinity stars must not poison vote totals
    attacker.postMessage({ type: 'vote', voterId: 'guest_1', targetId: 'host_1', stars: Number.NaN })
    attacker.postMessage({ type: 'vote', voterId: 'guest_1', targetId: 'host_1', stars: Number.POSITIVE_INFINITY })
    expect(hostState!.players.find((p) => p.id === 'host_1')?.votes).toBe(0)
    // Null snapshot must not crash host
    attacker.postMessage({ type: 'snapshot', playerId: 'guest_1', snapshot: null, revision: 99 })
    expect(hostState!.players.find((p) => p.id === 'guest_1')?.buildingCount).toBe(1)
    // Non-host forged phase:'results' must not prematurely end host match
    attacker.postMessage({ type: 'phase', phase: 'results', remainingSec: 0, tourIndex: 0, senderId: 'guest_1' })
    expect(hostState!.phase).toBe('building')

    // Disposing guest MUST actually send 'leave' so host removes guest_1
    guest.dispose()
    expect(hostState!.players.some((p) => p.id === 'guest_1')).toBe(false)
    host.dispose()
  })

  it('elects a deterministic new host on host leave, blocks non-host transitions, rejects forged self/bot/post-results votes, and syncs bot builds/scores on guests', () => {
    const factory = createMockBroadcastHub()
    const theme = BLITZ_THEMES[0]
    let hostState: BlitzRoomState | null = null
    let guestState: BlitzRoomState | null = null

    const host = new SkyBlitzController({
      roomCode: 'SYNC99',
      selfId: 'host_a',
      selfName: 'Host A',
      initialSnapshot: createBlitzStarterSnapshot('Host A', theme.recommendedWeather),
      theme,
      durationSec: 12,
      botsEnabled: true,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        hostState = s
      },
    })
    const guest = new SkyBlitzController({
      roomCode: 'SYNC99',
      selfId: 'guest_b',
      selfName: 'Guest B',
      initialSnapshot: createBlitzStarterSnapshot('Guest B', theme.recommendedWeather),
      theme,
      durationSec: 12,
      botsEnabled: true,
      broadcastChannelFactory: factory,
      onStateChange: (s) => {
        guestState = s
      },
    })

    host.startMatch()
    expect(hostState!.phase).toBe('building')
    expect(guestState!.phase).toBe('building')

    // Non-host cannot trigger finishBuildingNow()
    guest.finishBuildingNow()
    expect(guestState!.phase).toBe('building')

    // Bots advance deterministically on guest too (bot_fortress triggers at tick 7)
    for (let i = 0; i < 8; i++) {
      host.tickOneSecond()
      guest.tickOneSecond()
    }
    const guestBot = guestState!.players.find((p) => p.isBot)!
    expect(guestBot.revision).toBeGreaterThan(1)

    // Forged votes impersonating self or a bot are ignored
    const attacker = factory('cac-blitz:SYNC99')
    attacker.postMessage({ type: 'vote', voterId: 'host_a', targetId: 'guest_b', stars: 3 })
    attacker.postMessage({ type: 'vote', voterId: guestBot.id, targetId: 'guest_b', stars: 3 })
    expect(hostState!.players.find((p) => p.id === 'guest_b')?.votes).toBe(0)

    // Host leaves mid-match -> Guest deterministically becomes the new host and can finish the match!
    host.dispose()
    expect(guest.getSelfPlayer()?.isHost).toBe(true)
    guest.finishBuildingNow()
    expect(guestState!.phase).toBe('touring')
    for (let i = 0; i < guestState!.players.length; i++) guest.advanceTourStep()
    expect(guestState!.phase).toBe('results')

    // Late votes after results are ignored
    const scoresAtResults = guestState!.players.map((p) => p.votes)
    attacker.postMessage({ type: 'vote', voterId: 'host_a', targetId: 'guest_b', stars: 3 })
    expect(guestState!.players.map((p) => p.votes)).toEqual(scoresAtResults)

    // Disposing guest stops packets from resurrecting timers
    guest.dispose()
    attacker.postMessage({ type: 'phase', senderId: 'host_a', phase: 'building', remainingSec: 60, tourIndex: 0 })
    expect(guestState!.phase).toBe('results')
  })
})
