import type { TFn } from './prefs'
import type { TKey } from './th'

/**
 * Server refusals arrive as English Postgres/Supabase messages. Map the ones
 * players can hit to translated text; anything else is passed through.
 */
const KNOWN: { match: RegExp; key: TKey }[] = [
  { match: /already judged this pair/i, key: 'err.alreadyJudged' },
  { match: /too many votes/i, key: 'err.tooManyVotes' },
  { match: /not open for voting/i, key: 'err.votingClosed' },
  { match: /not accepting entries/i, key: 'err.entriesClosed' },
  { match: /only enter your own world/i, key: 'err.ownWorldOnly' },
  { match: /not enough stardust/i, key: 'err.notEnoughStardust' },
  { match: /already unlocked/i, key: 'err.alreadyUnlocked' },
  { match: /unknown item/i, key: 'err.unknownItem' },
  { match: /locked cosmetic item/i, key: 'err.lockedCosmetic' },
  { match: /exceeds contest budget|at least 1 building/i, key: 'err.contestBudget' },
  { match: /world must be public/i, key: 'err.worldMustBePublic' },
  { match: /not enough astral gems/i, key: 'err.notEnoughGems' },
  { match: /maximum world slots?(?: limit)? reached/i, key: 'err.maxWorldSlots' },
  { match: /world slot limit reached/i, key: 'err.worldSlotLimit' },
  { match: /already redeemed/i, key: 'err.promoAlreadyRedeemed' },
  { match: /too many promo code attempts/i, key: 'err.promoRateLimit' },
  { match: /promo code/i, key: 'err.promoInvalid' },
  { match: /insufficient season xp|not enough season xp/i, key: 'err.seasonXpLow' },
  { match: /reward already claimed/i, key: 'err.rewardClaimed' },
  { match: /premium season pass required/i, key: 'err.premiumPassRequired' },
  { match: /own blueprint/i, key: 'err.ownBlueprint' },
  { match: /blueprint already purchased/i, key: 'err.blueprintPurchased' },
  { match: /blueprint price(?: has)? changed/i, key: 'err.blueprintPriceChanged' },
  { match: /too many lanterns/i, key: 'err.lanternRateLimit' },
  { match: /contest already finalis/i, key: 'err.contestFinalised' },
  { match: /account is frozen/i, key: 'err.accountFrozen' },
  { match: /permanently deleted/i, key: 'err.accountDeleted' },
  { match: /daily report limit/i, key: 'err.reportLimit' },
  { match: /ai_credits_exhausted/i, key: 'err.aiCreditsOut' },
  { match: /rate_limited|magic wand quota|too many magic wand/i, key: 'err.wandRateLimit' },
  { match: /failed to fetch|networkerror|network request failed/i, key: 'err.network' },
]

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const m = (err as { message?: unknown }).message
    if (typeof m === 'string') return m
  }
  return String(err ?? '')
}

export function friendlyErrorKey(err: unknown): TKey | null {
  const msg = extractErrorMessage(err)
  return KNOWN.find((k) => k.match.test(msg))?.key ?? null
}

export function friendlyError(err: unknown, t: TFn): string {
  const key = friendlyErrorKey(err)
  if (key) return t(key)
  return extractErrorMessage(err)
}
