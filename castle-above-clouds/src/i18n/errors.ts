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
  { match: /world slot limit reached/i, key: 'err.worldSlotLimit' },
  { match: /already redeemed/i, key: 'err.promoAlreadyRedeemed' },
  { match: /promo code/i, key: 'err.promoInvalid' },
  { match: /insufficient season xp|not enough season xp/i, key: 'err.seasonXpLow' },
  { match: /own blueprint/i, key: 'err.ownBlueprint' },
  { match: /daily report limit/i, key: 'err.reportLimit' },
  { match: /ai_credits_exhausted/i, key: 'err.aiCreditsOut' },
  { match: /rate_limited|magic wand quota|too many magic wand/i, key: 'err.wandRateLimit' },
  { match: /failed to fetch|networkerror|network request failed/i, key: 'err.network' },
]

export function friendlyErrorKey(err: unknown): TKey | null {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return KNOWN.find((k) => k.match.test(msg))?.key ?? null
}

export function friendlyError(err: unknown, t: TFn): string {
  const key = friendlyErrorKey(err)
  if (key) return t(key)
  return err instanceof Error ? err.message : String(err)
}
