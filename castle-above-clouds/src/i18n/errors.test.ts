import { describe, expect, it } from 'vitest'
import { friendlyError, friendlyErrorKey } from './errors'
import { translate } from './prefs'

describe('friendlyError', () => {
  it('maps the server refusals players can hit to translated text', () => {
    expect(friendlyErrorKey(new Error('You already judged this pair today'))).toBe('err.alreadyJudged')
    expect(friendlyErrorKey(new Error('Too many votes — please slow down'))).toBe('err.tooManyVotes')
    expect(friendlyErrorKey(new Error('This contest is not accepting entries'))).toBe('err.entriesClosed')
    expect(friendlyErrorKey(new Error('Not enough Stardust'))).toBe('err.notEnoughStardust')
    expect(friendlyErrorKey(new Error('Locked cosmetic item: decor:sky_dragon'))).toBe('err.lockedCosmetic')
    expect(friendlyErrorKey(new Error('World exceeds contest budget'))).toBe('err.contestBudget')
    expect(friendlyErrorKey(new Error('World must be public to enter a contest'))).toBe('err.worldMustBePublic')
    expect(friendlyErrorKey(new Error('rate_limited_minute'))).toBe('err.wandRateLimit')
    expect(friendlyErrorKey(new Error('Not enough Astral Gems'))).toBe('err.notEnoughGems')
    expect(friendlyErrorKey(new Error('World slot limit reached'))).toBe('err.worldSlotLimit')
    expect(friendlyErrorKey(new Error('Maximum world slots reached (20)'))).toBe('err.maxWorldSlots')
    expect(friendlyErrorKey(new Error('Blueprint price changed'))).toBe('err.blueprintPriceChanged')
    expect(friendlyErrorKey({ message: 'Not enough Astral Gems' })).toBe('err.notEnoughGems')
    expect(friendlyErrorKey(new Error('Promo code already redeemed'))).toBe('err.promoAlreadyRedeemed')
    expect(friendlyErrorKey(new Error('Insufficient Season XP'))).toBe('err.seasonXpLow')
    expect(friendlyErrorKey(new Error('Cannot purchase your own blueprint'))).toBe('err.ownBlueprint')
    const th = friendlyError(new Error('This contest is not open for voting'), (k, v) => translate('th', k, v))
    expect(th).toBe('รอบประกวดนี้ปิดโหวตแล้ว')
    expect(friendlyError({ message: 'Maximum world slots reached (20)' }, (k, v) => translate('en', k, v))).not.toBe('[object Object]')
    // Prototype keys must not leak Function strings via translate()
    expect(translate('th', 'constructor' as never)).toBe('constructor')
  })

  it('passes unknown messages through unchanged', () => {
    expect(friendlyError(new Error('Something else'), (k) => k)).toBe('Something else')
  })
})
