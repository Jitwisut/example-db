import { describe, expect, it } from 'vitest'
import { STARDUST_SHOP, canPurchaseCosmetic, findLockedCosmeticsInSql, isItemUnlocked } from './cosmetics'

describe('Stardust Cosmetics Shop rules', () => {
  it('checks unlocked items and enforces balance + duplicate guards', () => {
    expect(STARDUST_SHOP.length).toBeGreaterThanOrEqual(7)
    expect(isItemUnlocked(undefined, [])).toBe(true)
    expect(isItemUnlocked('decor:sky_dragon', [])).toBe(false)
    expect(isItemUnlocked('decor:sky_dragon', ['decor:sky_dragon'])).toBe(true)

    // Insufficient balance
    const poor = canPurchaseCosmetic('decor:sky_dragon', 50, [])
    expect(poor.ok).toBe(false)

    // NaN / Infinity balance must be rejected
    expect(canPurchaseCosmetic('decor:floating_obelisk', Number.NaN, []).ok).toBe(false)
    expect(canPurchaseCosmetic('decor:floating_obelisk', Number.POSITIVE_INFINITY, []).ok).toBe(false)

    // Valid purchase
    const ok = canPurchaseCosmetic('decor:floating_obelisk', 120, [])
    expect(ok.ok).toBe(true)
    expect(ok.item?.cost).toBe(60)

    // Duplicate purchase blocked
    const dup = canPurchaseCosmetic('decor:floating_obelisk', 500, ['decor:floating_obelisk'])
    expect(dup.ok).toBe(false)
  })

  it('disambiguates roof:crystal vs biome:crystal in SQL literals', () => {
    expect(findLockedCosmeticsInSql("UPDATE buildings SET roof_color = 'crystal';", ['roof:crystal']).map((i) => i.key)).toEqual([])
    expect(findLockedCosmeticsInSql("UPDATE buildings SET roof_color = 'crystal';", ['biome:crystal']).map((i) => i.key)).toEqual([
      'roof:crystal',
    ])
    expect(
      findLockedCosmeticsInSql("INSERT OR REPLACE INTO world_meta (key, value) VALUES ('biome', 'crystal');", [
        'biome:crystal',
      ]).map((i) => i.key),
    ).toEqual([])
    expect(
      findLockedCosmeticsInSql("INSERT OR REPLACE INTO world_meta (key, value) VALUES ('biome', 'crystal');", [
        'roof:crystal',
      ]).map((i) => i.key),
    ).toEqual(['biome:crystal'])
    // Multi-statement SQL: world_meta weather update + crystal roof update must NOT falsely demand biome:crystal
    expect(
      findLockedCosmeticsInSql(
        "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', 'aurora'); UPDATE buildings SET roof_color = 'crystal';",
        ['roof:crystal'],
      ).map((i) => i.key),
    ).toEqual([])
    // Single-statement world_meta bypass attempt without literal 'biome' still demands biome:crystal
    expect(
      findLockedCosmeticsInSql("UPDATE world_meta SET value = 'crystal' WHERE key <> 'weather';", ['roof:crystal']).map(
        (i) => i.key,
      ),
    ).toEqual(['biome:crystal'])
  })
})
