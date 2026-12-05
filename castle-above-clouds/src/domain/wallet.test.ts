import { describe, expect, it } from 'vitest'
import { canPurchaseCosmetic, findLockedCosmeticsInSnapshot, STARDUST_SHOP } from './cosmetics'
import {
  computeBlueprintRevenueSplit,
  computePackageGems,
  getPaidLanternSpec,
  TOPUP_PACKAGES,
  UTILITY_PACKS,
} from './wallet'
import type { WorldSnapshot } from '../sql/types'

describe('Wallet, Top-Up Packages & Dual-Currency Economics', () => {
  it('computes First Top-Up Bonus only on first purchase', () => {
    const starter = TOPUP_PACKAGES.find((p) => p.id === 'gems_starter_39')!
    expect(computePackageGems(starter, true)).toBe(starter.gemsAmount + starter.bonusGems + starter.firstTopUpBonusGems)
    expect(computePackageGems(starter, false)).toBe(starter.gemsAmount + starter.bonusGems)

    const chest = TOPUP_PACKAGES.find((p) => p.id === 'gems_sovereign_499')!
    expect(computePackageGems(chest, true)).toBe(800 + 150)
    expect(computePackageGems(chest, false)).toBe(800)
  })

  it('splits Blueprint Marketplace revenue strictly 70% creator / 30% platform', () => {
    expect(computeBlueprintRevenueSplit(100)).toEqual({ creatorShare: 70, platformFee: 30 })
    expect(computeBlueprintRevenueSplit(30)).toEqual({ creatorShare: 21, platformFee: 9 })
    expect(computeBlueprintRevenueSplit(25)).toEqual({ creatorShare: 17, platformFee: 8 })
    const split = computeBlueprintRevenueSplit(77)
    expect(split.creatorShare + split.platformFee).toBe(77)
  })

  it('checks dual-currency affordability (Stardust vs Astral Gems) accurately', () => {
    const obelisk = STARDUST_SHOP.find((c) => c.key === 'decor:floating_obelisk')!
    expect(obelisk.currency ?? 'stardust').toBe('stardust')
    expect(canPurchaseCosmetic(obelisk.key, 59, [], 500).ok).toBe(false)
    expect(canPurchaseCosmetic(obelisk.key, 60, [], 0).ok).toBe(true)

    const crystalBiome = STARDUST_SHOP.find((c) => c.key === 'biome:crystal')!
    expect(crystalBiome.currency).toBe('gems')
    expect(canPurchaseCosmetic(crystalBiome.key, 9999, [], 40).ok).toBe(false)
    expect(canPurchaseCosmetic(crystalBiome.key, 0, [], 45).ok).toBe(true)
    expect(canPurchaseCosmetic(crystalBiome.key, 0, ['biome:crystal'], 999).ok).toBe(false)
  })

  it('detects locked Island Biomes and Mythic 3D decorations inside WorldSnapshot', () => {
    const base: WorldSnapshot = {
      meta: { title: 'Test', weather: 'moonlit', template: 'starter_keep', description: '', biome: 'crystal' },
      islands: [],
      buildings: [],
      decorations: [
        { id: 1, island_id: 1, kind: 'astral_whale', color: 'cyan', x: 0, z: 0, y_offset: 0, rot_y: 0, scale: 1 },
      ],
      residents: [],
      lanterns: [],
      routes: [],
      triggers: [],
      pins: [],
    }
    const locked = findLockedCosmeticsInSnapshot(base, []).map((c) => c.key)
    expect(locked).toContain('biome:crystal')
    expect(locked).toContain('decor:astral_whale')

    const partial = findLockedCosmeticsInSnapshot(base, ['biome:crystal']).map((c) => c.key)
    expect(partial).toEqual(['decor:astral_whale'])

    const clear = findLockedCosmeticsInSnapshot(base, ['biome:crystal', 'decor:astral_whale'])
    expect(clear).toEqual([])
  })

  it('exposes paid lantern tiers and utility packs with positive non-zero values', () => {
    expect(getPaidLanternSpec('standard').costGems).toBe(0)
    expect(getPaidLanternSpec('golden').costGems).toBe(15)
    expect(getPaidLanternSpec('fireworks').costGems).toBe(35)
    expect(getPaidLanternSpec('dragon').costGems).toBe(70)
    expect(UTILITY_PACKS.some((p) => p.key === 'ai_credits_25' && p.grantsAiCredits === 25)).toBe(true)
    expect(UTILITY_PACKS.some((p) => p.key === 'world_slot_1' && p.grantsWorldSlots === 1)).toBe(true)
  })
})
