import {
  Bot,
  Castle,
  Check,
  Copy,
  Crown,
  FastForward,
  Flame,
  LogIn,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Timer,
  User,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { blitzThemePrompt, blitzThemeTitle } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import { BLITZ_THEMES, sanitizeRoomCode } from '../services/realtimeBlitz'
import type { BlitzPlayer, BlitzRoomState, BlitzTheme } from '../sql/types'
import { Field, IconButton, Modal, Rank, Switch, useBottomInset } from './kit'

interface BlitzOverlayProps {
  state: BlitzRoomState
  selfId: string
  rankedPlayers: BlitzPlayer[]
  onJoinRoomCode: (code: string) => void
  onUpdateConfig: (cfg: { theme?: BlitzTheme; durationSec?: number; botsEnabled?: boolean }) => void
  onStartMatch: () => void
  onFinishBuildingNow: () => void
  onAdvanceTour: () => void
  onCastVote: (targetId: string, stars: number) => void
  onSendEmote: (icon: string) => void
  onSaveCastle: () => Promise<void>
  onPlayAgain: () => void
  onLeaveBlitz: () => void
}

/** Emote values travel over the network unchanged; they are drawn as icons. */
const EMOTES: { value: string; icon: LucideIcon }[] = [
  { value: '✨', icon: Sparkles },
  { value: '🔥', icon: Flame },
  { value: '🏰', icon: Castle },
]

function EmoteIcon({ value }: { value: string }) {
  const found = EMOTES.find((e) => e.value === value)
  if (!found) return null
  const Icon = found.icon
  return <Icon size={14} className="text-brass" aria-hidden="true" />
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

/** Bot names carry a "(Bot)" suffix in the data; the UI marks bots with an icon and label instead. */
const displayName = (p: BlitzPlayer) => p.name.replace(/\s*\(Bot\)\s*$/i, '')

function PlayerIcon({ bot }: { bot: boolean }) {
  return bot ? <Bot size={15} aria-hidden="true" /> : <User size={15} aria-hidden="true" />
}

export function BlitzOverlay({
  state,
  selfId,
  rankedPlayers,
  onJoinRoomCode,
  onUpdateConfig,
  onStartMatch,
  onFinishBuildingNow,
  onAdvanceTour,
  onCastVote,
  onSendEmote,
  onSaveCastle,
  onPlayAgain,
  onLeaveBlitz,
}: BlitzOverlayProps) {
  const { t, lang } = usePrefs()
  const [joinInput, setJoinInput] = useState('')
  const [copied, setCopied] = useState(false)
  const [savingCastle, setSavingCastle] = useState(false)
  const [savedDone, setSavedDone] = useState(false)
  const tourRef = useRef<HTMLDivElement | null>(null)
  useBottomInset(tourRef, state.phase === 'touring')

  const copyInvite = async () => {
    const url = `${window.location.origin}/blitz/${state.roomCode}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  /* ---------------- Lobby ---------------- */
  if (state.phase === 'lobby') {
    return (
      <Modal
        title={t('blitz.title')}
        eyebrow={state.transportMode === 'supabase' ? t('blitz.online') : t('blitz.local')}
        wide
        clear
        onClose={onLeaveBlitz}
        closeLabel={t('blitz.leave')}
      >
        <section className="box row-between">
          <div>
            <div className="field__label">{t('blitz.roomCode')}</div>
            <div className="room-code">{state.roomCode}</div>
            <div className="field__hint">{t('blitz.roomHint')}</div>
          </div>
          <div className="stack-sm">
            <button type="button" className="btn" onClick={() => void copyInvite()}>
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied ? t('common.copied') : t('blitz.copyInvite')}
            </button>
            <form
              className="field__row"
              onSubmit={(e) => {
                e.preventDefault()
                const c = sanitizeRoomCode(joinInput)
                if (c.length >= 3) {
                  onJoinRoomCode(c)
                  setJoinInput('')
                }
              }}
            >
              <input
                className="input input--code"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder={t('blitz.joinPh')}
                aria-label={t('blitz.joinPh')}
                maxLength={12}
                style={{ width: '9.5rem' }}
              />
              <button type="submit" className="btn" disabled={sanitizeRoomCode(joinInput).length < 3}>
                <LogIn size={15} aria-hidden="true" /> {t('blitz.join')}
              </button>
            </form>
          </div>
        </section>

        <div className="grid-2">
          <Field label={t('blitz.theme')} hint={blitzThemePrompt(state.theme, lang)}>
            {(id) => (
              <select
                id={id}
                className="select"
                value={state.theme.id}
                onChange={(e) => {
                  const found = BLITZ_THEMES.find((th) => th.id === e.target.value)
                  if (found) onUpdateConfig({ theme: found })
                }}
              >
                {BLITZ_THEMES.map((th) => (
                  <option key={th.id} value={th.id}>
                    {blitzThemeTitle(th, lang)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="stack">
            <div className="field">
              <span className="field__label">{t('blitz.duration')}</span>
              <div className="seg seg--block" role="group" aria-label={t('blitz.duration')}>
                <button
                  type="button"
                  className="seg__item"
                  aria-pressed={state.durationSec === 180}
                  onClick={() => onUpdateConfig({ durationSec: 180 })}
                >
                  <Timer size={15} aria-hidden="true" /> {t('blitz.quick')}
                </button>
                <button
                  type="button"
                  className="seg__item"
                  aria-pressed={state.durationSec === 600}
                  onClick={() => onUpdateConfig({ durationSec: 600 })}
                >
                  <Timer size={15} aria-hidden="true" /> {t('blitz.standard')}
                </button>
              </div>
            </div>
            <Switch
              checked={state.botsEnabled}
              onChange={(on) => onUpdateConfig({ botsEnabled: on })}
              label={t('blitz.bots')}
              hint={t('blitz.botsHint')}
            />
          </div>
        </div>

        <section className="stack-sm">
          <h3 className="section-label">{t('blitz.players', { n: state.players.length })}</h3>
          <div className="row">
            {state.players.map((p) => (
              <span key={p.id} className={`chip ${p.id === selfId ? 'chip--brass' : ''}`}>
                <PlayerIcon bot={p.isBot} />
                {displayName(p)}
                {p.isBot ? ` · ${t('common.bot')}` : ''}
                {p.id === selfId ? ` · ${t('common.you')}` : ''}
              </span>
            ))}
          </div>
        </section>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--ghost" onClick={onLeaveBlitz}>
            {t('blitz.leave')}
          </button>
          <button type="button" className="btn btn--primary btn--lg" onClick={onStartMatch} data-autofocus>
            <Play size={17} aria-hidden="true" /> {t('blitz.start')}
          </button>
        </div>
      </Modal>
    )
  }

  /* ---------------- Building ---------------- */
  if (state.phase === 'building') {
    const urgent = state.remainingSec <= 10
    const isHost = Boolean(state.players.find((p) => p.id === selfId)?.isHost)
    return (
      <>
        <div className={`hud-top panel ${urgent ? 'is-urgent' : ''}`} role="region" aria-label={t('blitz.title')}>
          <div className="row" style={{ gap: 'var(--sp-4)' }}>
            <div className="timer" role="timer" aria-label={`${t('blitz.timeLeft')} ${formatClock(state.remainingSec)}`}>
              <Timer size={20} aria-hidden="true" />
              {formatClock(state.remainingSec)}
            </div>
            <div>
              <div className="hud-title">{blitzThemeTitle(state.theme, lang)}</div>
              <div className="hud-meta">{t('blitz.roomLine', { code: state.roomCode, n: state.players.length })}</div>
            </div>
          </div>
          <div className="row">
            <div className="row" role="group" aria-label={t('blitz.emote')} style={{ gap: '0.25rem' }}>
              {EMOTES.map((em) => (
                <IconButton key={em.value} label={t('blitz.emote')} icon={em.icon} ghost size="sm" onClick={() => onSendEmote(em.value)} tipSide="bottom" />
              ))}
            </div>
            {isHost ? (
              <button type="button" className="btn btn--sm" onClick={onFinishBuildingNow}>
                <FastForward size={15} aria-hidden="true" /> {t('blitz.finishNow')}
              </button>
            ) : null}
            <IconButton label={t('blitz.leave')} icon={X} ghost size="sm" onClick={onLeaveBlitz} tipSide="bottom" />
          </div>
        </div>

        <aside className="side-list side-list--compact panel" aria-labelledby="blitz-rivals">
          <div className="side-list__head">
            <h2 id="blitz-rivals" className="section-label" style={{ margin: 0 }}>
              {t('blitz.rivals')}
            </h2>
          </div>
          <div className="side-list__body">
            {state.players.map((p) => (
              <div key={p.id} className={`list-row ${p.id === selfId ? 'is-active' : ''}`} style={{ minHeight: '2.75rem' }}>
                <PlayerIcon bot={p.isBot} />
                <div className="list-row__main">
                  <div className="list-row__title" style={{ fontSize: 'var(--fs-sm)' }}>
                    {displayName(p)}
                  </div>
                  <div className="list-row__meta">{t('blitz.rivalStats', { b: p.buildingCount, d: p.decorationCount })}</div>
                </div>
                {p.lastEmote && Date.now() - p.lastEmote.ts < 4500 ? <EmoteIcon value={p.lastEmote.icon} /> : null}
              </div>
            ))}
          </div>
        </aside>
      </>
    )
  }

  /* ---------------- Island tour & voting ---------------- */
  if (state.phase === 'touring') {
    const current = state.players[state.tourIndex] ?? state.players[0]
    const isSelf = current?.id === selfId
    const isHost = Boolean(state.players.find((p) => p.id === selfId)?.isHost)
    const myStars = current ? state.myVotes[current.id] ?? 0 : 0

    return (
      <div ref={tourRef} className="hud-bottom hud-bottom--wide panel" role="region" aria-label={t('blitz.rate')}>
        <div className="hud-bottom__info">
          <div className="eyebrow">{t('blitz.tour', { i: state.tourIndex + 1, n: state.players.length, s: state.tourRemainingSec })}</div>
          <div className="hud-title row" style={{ gap: '0.4rem' }}>
            {current ? <PlayerIcon bot={current.isBot} /> : null}
            {current ? displayName(current) : null}
            {isSelf ? <span className="chip chip--brass">{t('blitz.yourIsland')}</span> : null}
          </div>
          <div className="hud-meta">{t('blitz.rivalStats', { b: current?.buildingCount ?? 0, d: current?.decorationCount ?? 0 })}</div>
        </div>

        {!isSelf && current ? (
          <div className="row" role="group" aria-label={t('blitz.rate')}>
            {[1, 2, 3].map((stars) => (
              <button
                key={stars}
                type="button"
                className="btn"
                aria-pressed={myStars === stars}
                aria-label={t('blitz.stars', { n: stars })}
                onClick={() => onCastVote(current.id, stars)}
              >
                <span className="stars" aria-hidden="true">
                  {Array.from({ length: stars }, (_, i) => (
                    <Star key={i} size={15} fill="currentColor" />
                  ))}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <span className="chip chip--sky">{t('blitz.beingViewed')}</span>
        )}

        {isHost ? (
          <button type="button" className="btn btn--ghost" onClick={onAdvanceTour}>
            <FastForward size={15} aria-hidden="true" /> {t('blitz.nextIsland')}
          </button>
        ) : null}
      </div>
    )
  }

  /* ---------------- Results ---------------- */
  const winner = rankedPlayers[0]
  return (
    <Modal
      title={
        <span className="row" style={{ gap: '0.5rem' }}>
          <Crown size={22} style={{ color: 'var(--rank-1)' }} aria-hidden="true" />
          {t('blitz.champion', { name: winner ? displayName(winner) : '—' })}
        </span>
      }
      eyebrow={t('blitz.results', { code: state.roomCode })}
      wide
      clear
      onClose={onLeaveBlitz}
    >
      {state.stardustAwarded ? (
        <div className="notice notice--brass" role="status">
          <Sparkles size={16} className="text-brass" aria-hidden="true" />
          <span>{t('blitz.reward', { n: state.stardustAwarded })}</span>
        </div>
      ) : null}

      <div className="list">
        {rankedPlayers.map((p, idx) => (
          <div key={p.id} className={`list-row ${p.id === selfId ? 'is-active' : ''}`}>
            <Rank n={idx + 1} />
            <div className="list-row__main">
              <div className="list-row__title">
                {displayName(p)}
                {p.id === selfId ? ` · ${t('common.you')}` : ''}
              </div>
              <div className="list-row__meta">{t('blitz.rivalStats', { b: p.buildingCount, d: p.decorationCount })}</div>
            </div>
            <span className="row text-brass" style={{ gap: '0.3rem' }}>
              <Star size={14} fill="currentColor" aria-hidden="true" /> {t('blitz.points', { n: p.votes })}
            </span>
          </div>
        ))}
      </div>

      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn--ghost" onClick={onLeaveBlitz}>
          {t('blitz.backBuild')}
        </button>
        <button
          type="button"
          className="btn"
          disabled={savingCastle || savedDone}
          aria-busy={savingCastle}
          onClick={async () => {
            setSavingCastle(true)
            try {
              await onSaveCastle()
              setSavedDone(true)
            } finally {
              setSavingCastle(false)
            }
          }}
        >
          {savedDone ? <Check size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
          {savedDone ? t('blitz.kept') : savingCastle ? t('common.saving') : t('blitz.keep')}
        </button>
        <button type="button" className="btn btn--primary" onClick={onPlayAgain} data-autofocus>
          <RotateCcw size={15} aria-hidden="true" /> {t('blitz.again')}
        </button>
      </div>
    </Modal>
  )
}
