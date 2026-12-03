/**
 * Persistent game chrome: top bar, game menu (settings), main menu, camera
 * tools and the toast. Everything here frames the 3D world without covering it.
 */
import {
  Castle,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CloudLightning,
  CloudSnow,
  Compass,
  Globe,
  Hammer,
  History,
  Lightbulb,
  Lock,
  Menu,
  Moon,
  Rotate3d,
  RotateCcw,
  Shield,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Swords,
  Trophy,
  User,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { weatherName } from '../i18n/content'
import { type Lang, type TextScale, usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { WeatherMeta } from '../engine/weather'
import type { WeatherPreset } from '../sql/types'
import { IconButton, Switch } from './kit'

export type ShellMode = 'home' | 'build' | 'visit' | 'sky' | 'duel' | 'blitz'
export type NavTarget = 'build' | 'sky' | 'blitz' | 'arena' | 'duel'

export const WEATHER_ICONS: Record<WeatherPreset, LucideIcon> = {
  moonlit: Moon,
  dawn: Sunrise,
  sunset: Sunset,
  storm: CloudLightning,
  aurora: Sparkles,
  snow: CloudSnow,
  eclipse: Sun,
}

const NAV_ITEMS: { id: NavTarget; key: TKey; icon: LucideIcon }[] = [
  { id: 'build', key: 'nav.build', icon: Hammer },
  { id: 'sky', key: 'nav.sky', icon: Globe },
  { id: 'blitz', key: 'nav.blitz', icon: Zap },
  { id: 'arena', key: 'nav.arena', icon: Trophy },
  { id: 'duel', key: 'nav.duel', icon: Swords },
]

function isCurrent(id: NavTarget, mode: ShellMode, arenaOpen: boolean) {
  if (id === 'arena') return arenaOpen
  if (arenaOpen) return false
  return id === mode
}

/* ----------------------------------------------------------------------- */
/* Top bar                                                                 */
/* ----------------------------------------------------------------------- */

interface TopBarProps {
  mode: ShellMode
  arenaOpen: boolean
  title: string | null
  titleEditable: boolean
  onTitleCommit: (title: string) => void
  weather: WeatherPreset | null
  weatherList: WeatherMeta[]
  isWeatherLocked: (w: WeatherMeta) => boolean
  onWeatherChange: (w: WeatherMeta) => void
  username: string | null
  stardust: number | null
  onNavigate: (target: NavTarget) => void
  onHome: () => void
  onOpenShop: () => void
  onOpenAccount: () => void
  onOpenMenu: () => void
}

export function TopBar(props: TopBarProps) {
  const { t } = usePrefs()
  const { mode } = props
  return (
    <header className="topbar">
      <div className="topbar__left">
        <div className="brand-bar panel">
          <button type="button" className="brand" onClick={props.onHome} aria-label={t('brand.home')} data-tip={t('brand.home')} data-tip-side="bottom">
            <Castle size={20} className="brand__mark" aria-hidden="true" />
            <span className="brand__text">{t('brand.name')}</span>
          </button>
          {props.title !== null && mode !== 'home' ? (
            <>
              <span className="brand-sep" aria-hidden="true" />
              {props.titleEditable ? (
                <input
                  className="title-input"
                  defaultValue={props.title}
                  key={`title-${props.title}`}
                  maxLength={60}
                  onBlur={(e) => props.onTitleCommit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                  aria-label={t('title.input')}
                />
              ) : (
                <span className="title-text" title={props.title}>
                  {props.title}
                </span>
              )}
            </>
          ) : null}
          {props.weather && (mode === 'build' || mode === 'visit') ? (
            <WeatherPicker
              value={props.weather}
              list={props.weatherList}
              isLocked={props.isWeatherLocked}
              onChange={props.onWeatherChange}
            />
          ) : null}
        </div>
      </div>

      <div className="topbar__right">
        {mode !== 'home' ? (
        <nav className="gamenav panel" aria-label={t('nav.label')}>
          {NAV_ITEMS.map(({ id, key, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="gamenav__item"
              aria-current={isCurrent(id, mode, props.arenaOpen) ? 'page' : undefined}
              aria-label={t(key)}
              data-tip={t(key)}
              data-tip-side="bottom"
              onClick={() => props.onNavigate(id)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{t(key)}</span>
            </button>
          ))}
        </nav>
        ) : null}

        <div className="topbar-cluster panel">
          <button
            type="button"
            className="stardust-btn"
            onClick={props.onOpenShop}
            aria-label={`${t('nav.shop')} · ${props.stardust ?? 0}`}
            data-tip={t('nav.shop')}
            data-tip-side="bottom"
          >
            <Sparkles size={15} aria-hidden="true" />
            {props.stardust ?? null}
          </button>
          <button
            type="button"
            className="account-btn"
            onClick={props.onOpenAccount}
            aria-label={props.username ? t('nav.account', { name: props.username }) : t('nav.signIn')}
          >
            <User size={16} aria-hidden="true" />
            <span className="label-text">{props.username ? `@${props.username}` : t('nav.signIn')}</span>
          </button>
          <IconButton label={t('nav.menu')} icon={Menu} ghost onClick={props.onOpenMenu} tipSide="bottom" />
        </div>
      </div>
    </header>
  )
}

function WeatherPicker({
  value,
  list,
  isLocked,
  onChange,
}: {
  value: WeatherPreset
  list: WeatherMeta[]
  isLocked: (w: WeatherMeta) => boolean
  onChange: (w: WeatherMeta) => void
}) {
  const { t, lang } = usePrefs()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const current = list.find((w) => w.id === value) ?? list[0]
  const CurrentIcon = WEATHER_ICONS[current.id]

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        wrapRef.current?.querySelector<HTMLButtonElement>('.weather-btn')?.focus()
      }
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey, true)
    wrapRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  return (
    <div className="popover-anchor" ref={wrapRef}>
      <button
        type="button"
        className="weather-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('weather.current', { name: weatherName(current, lang) })}
        onClick={() => setOpen((v) => !v)}
      >
        <CurrentIcon size={16} aria-hidden="true" />
        <span className="weather-btn__name">{weatherName(current, lang)}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open ? (
        <div className="menu-pop panel" role="menu" aria-label={t('weather.label')}>
          {list.map((w) => {
            const Icon = WEATHER_ICONS[w.id]
            const locked = isLocked(w)
            return (
              <button
                key={w.id}
                type="button"
                role="menuitemradio"
                aria-checked={w.id === value}
                className="menu-pop__item"
                onClick={() => {
                  setOpen(false)
                  onChange(w)
                }}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="grow">{weatherName(w, lang)}</span>
                {locked ? (
                  <span className="chip chip--brass">
                    <Lock size={11} aria-hidden="true" /> <span className="sr-only">{t('weather.locked')}</span>
                  </span>
                ) : w.id === value ? (
                  <Check size={15} aria-hidden="true" />
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

/* ----------------------------------------------------------------------- */
/* Game menu sheet: modes (mobile), game actions, settings, shortcuts      */
/* ----------------------------------------------------------------------- */

interface GameMenuProps {
  mode: ShellMode
  arenaOpen: boolean
  muted: boolean
  isLocalMode: boolean
  canStartNewWorld: boolean
  canOpenAdmin: boolean
  onClose: () => void
  onNavigate: (target: NavTarget) => void
  onToggleMute: () => void
  onNewWorld: () => void
  onExplore: () => void
  onAdmin: () => void
}

const LANGS: { id: Lang; label: string }[] = [
  { id: 'th', label: 'ไทย' },
  { id: 'en', label: 'English' },
]
const TEXT_SIZES: TextScale[] = ['md', 'lg', 'xl']

export function GameMenu(props: GameMenuProps) {
  const { t, lang, setLang, textScale, setTextScale, reducedMotion, setReducedMotion, colorAssist, setColorAssist } =
    usePrefs()
  const sheetRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(props.onClose)
  onCloseRef.current = props.onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    sheetRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [])

  const go = (fn: () => void) => () => {
    props.onClose()
    fn()
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={props.onClose} />
      <aside ref={sheetRef} className="sheet panel" role="dialog" aria-modal="true" aria-labelledby="game-menu-title">
        <div className="sheet__head">
          <h2 id="game-menu-title" className="modal__title">
            {t('menu.title')}
          </h2>
          <IconButton label={t('common.close')} icon={X} ghost onClick={props.onClose} tipSide="left" />
        </div>
        <div className="sheet__body">
          <section className="sheet-section sheet-modes">
            <h3>{t('menu.modes')}</h3>
            {NAV_ITEMS.map(({ id, key, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="sheet-link"
                aria-current={isCurrent(id, props.mode, props.arenaOpen) ? 'page' : undefined}
                onClick={go(() => props.onNavigate(id))}
              >
                <Icon size={18} aria-hidden="true" />
                {t(key)}
              </button>
            ))}
          </section>

          <section className="sheet-section">
            <h3>{t('menu.game')}</h3>
            <button type="button" className="sheet-link" onClick={go(props.onExplore)}>
              <Compass size={18} aria-hidden="true" />
              {t('menu.explore')}
            </button>
            {props.canStartNewWorld ? (
              <button type="button" className="sheet-link" onClick={go(props.onNewWorld)}>
                <Castle size={18} aria-hidden="true" />
                {t('menu.newWorld')}
              </button>
            ) : null}
            {props.canOpenAdmin ? (
              <button type="button" className="sheet-link" onClick={go(props.onAdmin)}>
                <Shield size={18} aria-hidden="true" />
                {t('menu.admin')}
              </button>
            ) : null}
          </section>

          <section className="sheet-section">
            <h3>{t('menu.settings')}</h3>
            <div className="field">
              <span className="field__label">{t('set.language')}</span>
              <div className="seg seg--block" role="group" aria-label={t('set.language')}>
                {LANGS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    lang={l.id}
                    className="seg__item"
                    aria-pressed={lang === l.id}
                    onClick={() => setLang(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="field__label">{t('set.textSize')}</span>
              <div className="seg seg--block" role="group" aria-label={t('set.textSize')}>
                {TEXT_SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="seg__item"
                    aria-pressed={textScale === s}
                    onClick={() => setTextScale(s)}
                  >
                    {t(`set.text.${s}` as TKey)}
                  </button>
                ))}
              </div>
            </div>
            <Switch checked={!props.muted} onChange={props.onToggleMute} label={t('set.sound')} />
            <Switch
              checked={reducedMotion}
              onChange={setReducedMotion}
              label={t('set.motion')}
              hint={t('set.motionHint')}
            />
            <Switch
              checked={colorAssist}
              onChange={setColorAssist}
              label={t('set.color')}
              hint={t('set.colorHint')}
            />
            {props.isLocalMode ? <p className="field__hint">{t('set.offline')}</p> : null}
          </section>

          <section className="sheet-section">
            <h3>{t('menu.help')}</h3>
            <div className="shortcut-list">
              <span>
                <span className="kbd">⌘</span> <span className="kbd">K</span>
              </span>
              <span>{t('help.rune')}</span>
              <span>
                <span className="kbd">⌘</span> <span className="kbd">↵</span>
              </span>
              <span>{t('help.run')}</span>
              <span className="kbd">R</span>
              <span>{t('help.rotate')}</span>
              <span className="kbd">Esc</span>
              <span>{t('help.cancel')}</span>
              <span>
                <span className="kbd">1</span> <span className="kbd">2</span> <span className="kbd">3</span>
              </span>
              <span>{t('help.duel')}</span>
            </div>
          </section>
        </div>
      </aside>
    </>
  )
}

/* ----------------------------------------------------------------------- */
/* Main menu (home)                                                        */
/* ----------------------------------------------------------------------- */

export function HomeMenu({ onNavigate }: { onNavigate: (target: NavTarget) => void }) {
  const { t } = usePrefs()
  const items: { id: NavTarget; label: TKey; hint: TKey; icon: LucideIcon; primary?: boolean }[] = [
    { id: 'build', label: 'home.build', hint: 'home.buildHint', icon: Hammer, primary: true },
    { id: 'blitz', label: 'home.blitz', hint: 'home.blitzHint', icon: Zap },
    { id: 'sky', label: 'home.sky', hint: 'home.skyHint', icon: Globe },
    { id: 'duel', label: 'home.duel', hint: 'home.duelHint', icon: Swords },
    { id: 'arena', label: 'home.arena', hint: 'home.arenaHint', icon: Trophy },
  ]
  return (
    <section className="home" aria-labelledby="home-title">
      <div>
        <h1 id="home-title" className="home__title">
          Castle
          <em>Above Clouds</em>
        </h1>
      </div>
      <p className="home__tagline">{t('home.tagline')}</p>
      <nav className="home__menu panel" aria-label={t('home.menu')}>
        {items.map(({ id, label, hint, icon: Icon, primary }) => (
          <button
            key={id}
            type="button"
            className={`home__item ${primary ? 'home__item--primary' : ''}`}
            onClick={() => onNavigate(id)}
            data-autofocus={primary ? true : undefined}
          >
            <span className="home__icon">
              <Icon size={18} aria-hidden="true" />
            </span>
            <span>
              <span className="home__label">{t(label)}</span>
              <span className="home__hint">{t(hint)}</span>
            </span>
            <ChevronRight size={16} className="home__chev" aria-hidden="true" />
          </button>
        ))}
      </nav>
    </section>
  )
}

/* ----------------------------------------------------------------------- */
/* Camera tools                                                            */
/* ----------------------------------------------------------------------- */

export function CameraTools(props: {
  showTimeLapse: boolean
  timeLapseOpen: boolean
  autoOrbit: boolean
  lampTags: boolean
  onTimeLapse: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
  onToggleOrbit: () => void
  onToggleTags: () => void
}) {
  const { t, reducedMotion } = usePrefs()
  return (
    <div className="camera-tools panel" role="toolbar" aria-label={t('cam.group')} aria-orientation="vertical">
      {props.showTimeLapse ? (
        <>
          <IconButton label={t('cam.timelapse')} icon={History} pressed={props.timeLapseOpen} onClick={props.onTimeLapse} tipSide="left" ghost />
          <hr />
        </>
      ) : null}
      <IconButton label={t('cam.zoomIn')} icon={ZoomIn} onClick={props.onZoomIn} tipSide="left" ghost className="cam-zoom" />
      <IconButton label={t('cam.zoomOut')} icon={ZoomOut} onClick={props.onZoomOut} tipSide="left" ghost className="cam-zoom" />
      <IconButton label={t('cam.reset')} icon={RotateCcw} onClick={props.onReset} tipSide="left" ghost />
      <IconButton
        label={t('cam.orbit')}
        icon={Rotate3d}
        pressed={props.autoOrbit && !reducedMotion}
        disabled={reducedMotion}
        onClick={props.onToggleOrbit}
        tipSide="left"
        ghost
      />
      <IconButton label={t('cam.tags')} icon={Lightbulb} pressed={props.lampTags} onClick={props.onToggleTags} tipSide="left" ghost />
    </div>
  )
}

/* ----------------------------------------------------------------------- */
/* Toast                                                                   */
/* ----------------------------------------------------------------------- */

export function Toast({ text, err }: { text: string; err?: boolean }) {
  return (
    <div className={`toast ${err ? 'toast--error' : ''}`} role={err ? 'alert' : 'status'} aria-live={err ? 'assertive' : 'polite'}>
      {err ? <CircleAlert size={16} aria-hidden="true" /> : <CircleCheck size={16} aria-hidden="true" />}
      <span>{text}</span>
    </div>
  )
}
