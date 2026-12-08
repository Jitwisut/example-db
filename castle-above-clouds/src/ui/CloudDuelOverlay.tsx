import { ArrowRight, CircleCheck, Crown, Eye, SkipForward, Sparkles, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { ECONOMY } from '../domain/cosmetics'
import { challengeTitle } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { DuelMatchup, DuelVoteResult } from '../sql/types'
import { IconButton, useBottomInset } from './kit'

interface CloudDuelOverlayProps {
  matchup: DuelMatchup | null
  loading: boolean
  activeSide: 'A' | 'B' | 'both'
  voting: boolean
  result: DuelVoteResult | null
  signedIn: boolean
  onFocusSide: (side: 'A' | 'B' | 'both') => void
  onVote: (winnerSide: 'A' | 'B') => void
  onNext: () => void
  onExit: () => void
  onOpenShop: () => void
}

export function CloudDuelOverlay({
  matchup,
  loading,
  activeSide,
  voting,
  result,
  signedIn,
  onFocusSide,
  onVote,
  onNext,
  onExit,
  onOpenShop,
}: CloudDuelOverlayProps) {
  const { t, lang } = usePrefs()
  const voteRef = useRef<HTMLDivElement | null>(null)
  const resultRef = useRef<HTMLDivElement | null>(null)
  useBottomInset(voteRef, !result)
  useBottomInset(resultRef, Boolean(result))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return
      }
      if (document.querySelector('[role="dialog"]')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '1') onFocusSide('A')
      else if (e.key === '2') onFocusSide('B')
      else if (e.key === '3') onFocusSide('both')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onFocusSide])

  const views: { side: 'A' | 'B' | 'both'; label: string; key: string }[] = [
    { side: 'A', label: t('duel.viewA'), key: '1' },
    { side: 'B', label: t('duel.viewB'), key: '2' },
    { side: 'both', label: t('duel.viewBoth'), key: '3' },
  ]

  return (
    <>
      <div className="hud-top panel" role="region" aria-label={t('nav.duel')}>
        <div className="grow">
          <div className="eyebrow">{t('duel.eyebrow')}</div>
          <div className="hud-title">{matchup ? challengeTitle(matchup.challenge, lang) : t('duel.finding')}</div>
          {matchup ? <div className="hud-meta">{t('duel.theme', { p: matchup.challenge.theme_prompt })}</div> : null}
        </div>
        <div className="row">
          <div className="seg" role="group" aria-label={t('duel.views')}>
            {views.map((v) => (
              <button
                key={v.side}
                type="button"
                className="seg__item"
                aria-pressed={activeSide === v.side}
                aria-keyshortcuts={v.key}
                onClick={() => onFocusSide(v.side)}
              >
                {v.side === 'both' ? <Eye size={15} aria-hidden="true" /> : null}
                {v.label}
                <span className="kbd" aria-hidden="true">
                  {v.key}
                </span>
              </button>
            ))}
          </div>
          <IconButton label={t('common.leave')} icon={X} ghost onClick={onExit} tipSide="bottom" />
        </div>
      </div>

      {result ? (
        <div ref={resultRef} className="hud-bottom hud-bottom--wide panel stack" role="status" style={{ alignItems: 'stretch' }}>
          <div className="row text-ok" style={{ fontWeight: 600 }}>
            <CircleCheck size={18} aria-hidden="true" />
            {t('duel.saved', { alt: result.winnerAltitudeAfter })}
          </div>
          <div className="vs-grid">
            <div className="vs-card is-winner">
              <div className="eyebrow">
                <Crown size={13} aria-hidden="true" /> {t('duel.winner')}
              </div>
              <div className="card__title">{result.winnerTitle}</div>
              <div className="field__hint">@{result.winnerUsername}</div>
              <div className="num text-ok" style={{ fontSize: 'var(--fs-sm)', marginTop: '0.25rem' }}>
                {result.winnerEloBefore} → {result.winnerEloAfter} (+{result.winnerEloAfter - result.winnerEloBefore})
              </div>
            </div>
            <div className="vs-card">
              <div className="eyebrow" style={{ color: 'var(--ink-3)' }}>
                {t('duel.challenger')}
              </div>
              <div className="card__title">{result.loserTitle}</div>
              <div className="field__hint">@{result.loserUsername}</div>
              <div className="num muted" style={{ fontSize: 'var(--fs-sm)', marginTop: '0.25rem' }}>
                {result.loserEloBefore} → {result.loserEloAfter}
              </div>
            </div>
          </div>
          <div className="row-between">
            <span className="field__hint" style={{ color: 'var(--brass-2)' }}>
              {result.stardustAwarded > 0
                ? t('duel.earned', { n: result.stardustAwarded, d: result.dailyStardustEarned, cap: ECONOMY.dailyVoteCap })
                : signedIn
                  ? t('duel.capReached', { cap: ECONOMY.dailyVoteCap })
                  : t('duel.signInToEarn', { n: ECONOMY.rewardVote })}
            </span>
            <div className="row">
              <button type="button" className="btn btn--ghost" onClick={onOpenShop}>
                <Sparkles size={15} aria-hidden="true" /> {t('nav.shop')}
              </button>
              <button type="button" className="btn btn--primary" onClick={onNext} data-autofocus>
                {t('duel.next')} <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div ref={voteRef} className="hud-bottom panel">
          {loading || !matchup ? (
            <span className="hud-meta" role="status" style={{ fontSize: 'var(--fs-sm)' }}>
              {loading ? t('duel.finding') : t('duel.notEnough')}
            </span>
          ) : (
            <>
              <button type="button" className="btn btn--primary btn--lg" disabled={voting} onClick={() => onVote('A')}>
                <Crown size={17} aria-hidden="true" /> {t('duel.voteA')}
              </button>
              <span className="hud-meta" style={{ textAlign: 'center' }}>
                {signedIn ? t('duel.reward', { n: ECONOMY.rewardVote }) : t('duel.rewardGuest')}
              </span>
              <button type="button" className="btn btn--primary btn--lg" disabled={voting} onClick={() => onVote('B')}>
                <Crown size={17} aria-hidden="true" /> {t('duel.voteB')}
              </button>
              <button type="button" className="btn btn--ghost" disabled={voting} onClick={onNext}>
                <SkipForward size={15} aria-hidden="true" /> {t('duel.skip')}
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
