import { describe, expect, it } from 'vitest'
import { STARDUST_SHOP, canPurchaseCosmetic, isItemUnlocked } from './cosmetics'

describe('Stardust Cosmetics Shop rules', () => {
  it('checks unlocked items and enforces balance + duplicate guards', () => {
    expect(STARDUST_SHOP.length).toBeGreaterThanOrEqual(7)
    expect(isItemUnlocked(undefined, [])).toBe(true)
    expect(isItemUnlocked('decor:sky_dragon', [])).toBe(false)
    expect(isItemUnlocked('decor:sky_dragon', ['decor:sky_dragon'])).toBe(true)

    // Insufficient balance
    const poor = canPurchaseCosmetic('decor:sky_dragon', 50, [])
    expect(poor.ok).toBe(false)

    // Valid purchase
    const ok = canPurchaseCosmetic('decor:floating_obelisk', 120, [])
    expect(ok.ok).toBe(true)
    expect(ok.item?.cost).toBe(60)

    // Duplicate purchase blocked
    const dup = canPurchaseCosmetic('decor:floating_obelisk', 500, ['decor:floating_obelisk'])
    expect(dup.ok).toBe(false)
  })
})
