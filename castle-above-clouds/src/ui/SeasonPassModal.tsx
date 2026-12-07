import { Award, Check, Crown, Gem, Lock, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { usePrefs } from '../i18n/prefs'
import type { AuthSession } from '../services/repository'
import type { SeasonInfo, SeasonProgress } from '../sql/types'
import { ErrorNote, Modal } from './kit'

export function SeasonPassModal({
  session,
  season,
  progress,
  onClose,
  onUnlockPass,
  onClaimReward,
  onOpenTopUp,
  onOpenAuth,
}: {
  session: AuthSession | null
  season: SeasonInfo
  progress: SeasonProgress
  onClose: () => void
  onUnlockPass: (seasonId: string) => Promise<void>
  onClaimReward: (seasonId: string, level: number, track: 'free' | 'premium') => Promise<void>
  onOpenTopUp: () => void
  onOpenAuth: () => void
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const rawMaxXp = season.tiers[season.tiers.length - 1]?.xpRequired ?? 1000
  const maxXp = Number.isFinite(rawMaxXp) && rawMaxXp > 0 ? rawMaxXp : 1000
  const pct = Math.max(0, Math.min(100, Math.round((progress.xp / maxXp) * 100)))
  const gems = session?.profile.gems ?? 0

  return (
    <Modal title={isTh ? season.thai_title : season.title} eyebrow="Sky Season Pass" wide onClose={onClose}>
      <section className="box notice--brass row-between">
        <div className="stack-sm">
          <div className="row" style={{ gap: '0.5rem' }}>
            <Award size={18} aria-hidden="true" />
            <strong>
              Season XP: <span className="num">{progress.xp}</span> / {maxXp} ({pct}%)
            </strong>
            {progress.has_premium ? (
              <span className="chip chip--sky">
                <Crown size={11} aria-hidden="true" /> Premium Active
              </span>
            ) : null}
          </div>
          <span className="field__hint">
            {isTh
              ? 'รับ Season XP อัตโนมัติจากการโหวตดวล (+25 XP) และแข่ง Sky Blitz (+40 XP)'
              : 'Earn Season XP automatically from Duel votes (+25 XP) and Sky Blitz matches (+40 XP).'}
          </span>
        </div>
        {!progress.has_premium ? (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy !== null}
            onClick={async () => {
              if (busy !== null) return
              if (!session) {
                onClose()
                onOpenAuth()
                return
              }
              if (gems < season.pass_cost_gems) {
                onOpenTopUp()
                return
              }
              setBusy('unlock')
              setError('')
              try {
                await onUnlockPass(season.id)
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err))
              } finally {
                setBusy(null)
              }
            }}
          >
            <Gem size={15} aria-hidden="true" />
            {isTh ? `ปลดล็อก Premium (${season.pass_cost_gems} Gems)` : `Unlock Premium (${season.pass_cost_gems} Gems)`}
          </button>
        ) : null}
      </section>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="list scroll-area">
        {season.tiers.map((tier) => {
          const reached = progress.xp >= tier.xpRequired
          const freeClaimed = progress.claimed_free_levels.includes(tier.level)
          const premClaimed = progress.claimed_premium_levels.includes(tier.level)
          return (
            <div key={tier.level} className={`list-row ${reached ? 'is-active' : ''}`} style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ minWidth: '5.5rem' }}>
                <div className="list-row__title">Lv.{tier.level}</div>
                <div className="list-row__meta num">{tier.xpRequired} XP</div>
              </div>

              <div className="grow grid-2" style={{ gap: '0.5rem' }}>
                <div className="box row-between" style={{ padding: '0.55rem 0.75rem' }}>
                  <div>
                    <div className="field__hint">{isTh ? 'สายฟรี' : 'Free Track'}</div>
                    <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{tier.freeRewardLabel}</div>
                  </div>
                  {freeClaimed ? (
                    <span className="chip" style={{ color: 'var(--ok)' }}>
                      <Check size={12} aria-hidden="true" /> {isTh ? 'รับแล้ว' : 'Claimed'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={!session || !reached || busy !== null}
                      onClick={async () => {
                        if (busy !== null) return
                        setBusy(`free-${tier.level}`)
                        setError('')
                        try {
                          await onClaimReward(season.id, tier.level, 'free')
                        } catch (err) {
                          setError(err instanceof Error ? err.message : String(err))
                        } finally {
                          setBusy(null)
                        }
                      }}
                    >
                      <Sparkles size={13} aria-hidden="true" /> {isTh ? 'รับ' : 'Claim'}
                    </button>
                  )}
                </div>

                <div className="box row-between" style={{ padding: '0.55rem 0.75rem', borderColor: 'rgba(242, 194, 123, 0.35)' }}>
                  <div>
                    <div className="field__hint text-brass">{isTh ? 'สาย Premium' : 'Premium Track'}</div>
                    <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{tier.premiumRewardLabel}</div>
                  </div>
                  {premClaimed ? (
                    <span className="chip" style={{ color: 'var(--ok)' }}>
                      <Check size={12} aria-hidden="true" /> {isTh ? 'รับแล้ว' : 'Claimed'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={`btn btn--sm ${progress.has_premium && reached ? 'btn--primary' : ''}`}
                      disabled={!session || !reached || !progress.has_premium || busy !== null}
                      onClick={async () => {
                        if (busy !== null) return
                        setBusy(`prem-${tier.level}`)
                        setError('')
                        try {
                          await onClaimReward(season.id, tier.level, 'premium')
                        } catch (err) {
                          setError(err instanceof Error ? err.message : String(err))
                        } finally {
                          setBusy(null)
                        }
                      }}
                    >
                      {!progress.has_premium ? <Lock size={12} aria-hidden="true" /> : <Crown size={12} aria-hidden="true" />}
                      {isTh ? 'รับ' : 'Claim'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
