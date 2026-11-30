import { describe, expect, it } from 'vitest'
import { computeEloUpdate, eloToSkyAltitude, layoutSharedSky } from './elo'
import type { PublishedWorld } from '../sql/types'

function mockWorld(idx: number, elo: number): PublishedWorld {
  return {
    id: `w_${idx}`,
    owner_id: `u_${idx}`,
    owner_username: `user_${idx}`,
    owner_display_name: `User ${idx}`,
    slug: `castle-${idx}`,
    title: `Castle ${idx}`,
    weather: 'moonlit',
    snapshot: {
      meta: { title: `Castle ${idx}`, weather: 'moonlit', template: 'starter_keep', description: '' },
      islands: [{ id: 1, name: 'Isle', altitude: 1200, district: 'Keep', radius: 6, x: 0, z: 0, seed: idx }],
      buildings: [],
      decorations: [],
      residents: [],
      lanterns: [],
      routes: [],
    },
    action_log: [],
    stats: { islands: 1, buildings: 0, decorations: 0, residents: 0, lanterns: 0, routes: 0, maxAltitude: 1200 },
    is_public: true,
    visit_count: 10,
    elo_rating: elo,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
}

describe('Elo rating, Altitude mapping, and Shared Sky layout', () => {
  it('rewards upsets more than expected wins and respects 800 floor', () => {
    const upset = computeEloUpdate(1100, 1400)
    const expected = computeEloUpdate(1400, 1100)
    expect(upset.delta).toBeGreaterThan(expected.delta)
    expect(upset.winnerAfter).toBe(1100 + upset.delta)
    expect(upset.loserAfter).toBe(1400 - upset.delta)

    const floor = computeEloUpdate(1200, 802)
    expect(floor.loserAfter).toBeGreaterThanOrEqual(800)
  })

  it('maps Elo monotonically to physical sky altitude within 1160..1380 m', () => {
    const low = eloToSkyAltitude(900)
    const mid = eloToSkyAltitude(1200)
    const high = eloToSkyAltitude(1500)
    const extreme = eloToSkyAltitude(2500)
    expect(low).toBeGreaterThanOrEqual(1160)
    expect(mid).toBeGreaterThan(low)
    expect(high).toBeGreaterThan(mid)
    expect(extreme).toBe(1380)
  })

  it('places Top 10 in Crown Ring above lower tiers without overlapping coordinates', () => {
    const worlds = Array.from({ length: 20 }, (_, i) => mockWorld(i + 1, 1120 + i * 20))
    const nodes = layoutSharedSky(worlds, 20)
    expect(nodes).toHaveLength(20)
    expect(nodes[0].rank).toBe(1)
    expect(nodes[0].tier).toBe('crown')
    expect(nodes[9].tier).toBe('crown')
    expect(nodes[10].tier).toBe('upper')
    expect(nodes[0].skyY).toBeGreaterThan(nodes[10].skyY)

    // Verify no two islands share identical 3D positions
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dist = Math.hypot(
          nodes[i].skyX - nodes[j].skyX,
          nodes[i].skyY - nodes[j].skyY,
          nodes[i].skyZ - nodes[j].skyZ,
        )
        expect(dist).toBeGreaterThan(6)
      }
    }
  })
})
