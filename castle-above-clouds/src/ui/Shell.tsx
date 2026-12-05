/**
 * Persistent Royal Fantasy game chrome:
 * - Top-left heraldic crest banner, player nameplate & level/XP bar
 * - Top-right beveled resource pills (Stardust, Astral Gems, AI Credits) with crimson '+' buttons + Settings gear
 * - Left vertical ornate navigation rail (with parchment active state)
 * - Bottom-left ornate circular compass camera dial + square gold-framed quick tools
 * - Bottom-right view switcher + HUD visibility eye toggle
 * - Slide-out Game Menu sheet, Home Menu, and Toast
 */
import {
  Award,
  BookOpen,
  Castle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  CloudLightning,
  CloudSnow,
  Compass,
  Eye,
  EyeOff,
  Feather,
  FileText,
  Gem,
  Globe,
  Hammer,
  History,
  Lightbulb,
  Lock,
  Moon,
  Plus,
  Rotate3d,
  Settings,
  Shield,
  Sparkles,
  Store,
  Sun,
  Sunrise,
  Sunset,
  Swords,
  Trophy,
  WandSparkles,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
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
/* Top bar (Top-left Heraldic Crest & Nameplate | Top-right Resource Bar)  */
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
  displayName?: string | null
  stardust: number | null
  gems?: number | null
  aiCredits?: number | null
  level?: number
  levelProgressPct?: number
  onNavigate: (target: NavTarget) => void
  onHome: () => void
  onOpenShop: () => void
  onOpenTopUp?: () => void
  onOpenPacks?: () => void
  onOpenAccount: () => void
  onOpenMenu: () => void
}

export function TopBar(props: TopBarProps) {
  const { t, lang } = usePrefs()
  const { mode } = props
  const isTh = lang === 'th'
  const showTitle = props.title !== null && mode !== 'home'
  const avatarText = (props.displayName || props.username || 'SA').slice(0, 2).toUpperCase()
  const level = props.level ?? 1
  const xpPct = Math.max(8, Math.min(100, props.levelProgressPct ?? 35))

  return (
    <header className="topbar">
      {/* Top-Left: Crimson Heraldic Crest + Player/Castle Nameplate + Quick Buttons */}
      <div className="topbar__left">
        <div className="crest-cluster">
          <button
            type="button"
            className="crest-banner"
            onClick={props.onHome}
            aria-label={t('brand.home')}
            data-tip={t('brand.home')}
            data-tip-side="bottom"
          >
            <span className="crest-banner__inner">
              <Castle size={22} aria-hidden="true" />
            </span>
          </button>

          <div className="crest-plate royal-frame">
            <button
              type="button"
              className="crest-avatar"
              onClick={props.onOpenAccount}
              aria-label={props.username ? t('nav.account', { name: props.username }) : t('nav.signIn')}
              data-tip={props.username ? `@${props.username}` : t('nav.signIn')}
              data-tip-side="bottom"
            >
              <span>{props.username ? avatarText : <Castle size={18} aria-hidden="true" />}</span>
            </button>

            <div className="crest-info">
              <div className="crest-info__top">
                {showTitle ? (
                  props.titleEditable ? (
                    <input
                      className="crest-title-input"
                      defaultValue={props.title ?? ''}
                      key={`title-${props.title}`}
                      maxLength={60}
                      onBlur={(e) => props.onTitleCommit(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      }}
                      aria-label={t('title.input')}
                    />
                  ) : (
                    <span className="crest-title-text" title={props.title ?? ''}>
                      {props.title}
                    </span>
                  )
                ) : (
                  <button type="button" className="crest-name-btn" onClick={props.onOpenAccount}>
                    {props.displayName || (props.username ? `@${props.username}` : t('brand.name'))}
                  </button>
                )}
              </div>
              <div className="crest-info__sub">
                <span className="crest-lv num">Lv. {level}</span>
                <span className="crest-xp" aria-hidden="true">
                  <span style={{ width: `${xpPct}%` }} />
                </span>
                {props.username ? <span className="crest-handle">@{props.username}</span> : null}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="royal-sq-btn"
            onClick={props.onOpenAccount}
            aria-label={props.username ? t('tool.share') : t('nav.signIn')}
            data-tip={props.username ? t('tool.share') : t('nav.signIn')}
            data-tip-side="bottom"
          >
            <Feather size={17} aria-hidden="true" />
          </button>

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

      {/* Top-Right: Beveled Resource Pills with Crimson '+' + Settings Gear */}
      <div className="topbar__right">
        <div className="res-bar">
          <div className="res-pill royal-frame">
            <button
              type="button"
              className="res-pill__main"
              onClick={props.onOpenShop}
              aria-label={`${t('nav.shop')} · ${props.stardust ?? 0}`}
              data-tip={isTh ? 'ผงดาว Stardust (ร้านค้า)' : 'Stardust Shop'}
              data-tip-side="bottom"
            >
              <span className="res-icon res-icon--gold">
                <Sparkles size={15} aria-hidden="true" />
              </span>
              <span className="res-val num">{(props.stardust ?? 0).toLocaleString()}</span>
            </button>
            <button
              type="button"
              className="res-plus"
              onClick={props.onOpenShop}
              aria-label={t('nav.shop')}
              data-tip={t('nav.shop')}
              data-tip-side="bottom"
            >
              <Plus size={12} strokeWidth={3} aria-hidden="true" />
            </button>
          </div>

          <div className="res-pill res-pill--gems royal-frame">
            <button
              type="button"
              className="res-pill__main"
              onClick={props.onOpenTopUp ?? props.onOpenShop}
              aria-label={`Astral Gems · ${props.gems ?? 0}`}
              data-tip={isTh ? 'อัญมณี Astral Gems (เติมเงิน)' : 'Astral Gems (Top Up)'}
              data-tip-side="bottom"
            >
              <span className="res-icon res-icon--gem">
                <Gem size={15} aria-hidden="true" />
              </span>
              <span className="res-val num">{(props.gems ?? 0).toLocaleString()}</span>
            </button>
            <button
              type="button"
              className="res-plus"
              onClick={props.onOpenTopUp ?? props.onOpenShop}
              aria-label={isTh ? 'เติม Astral Gems' : 'Top Up Gems'}
              data-tip={isTh ? 'เติม Astral Gems' : 'Top Up Gems'}
              data-tip-side="bottom"
            >
              <Plus size={12} strokeWidth={3} aria-hidden="true" />
            </button>
          </div>

          {props.aiCredits !== null && props.aiCredits !== undefined ? (
            <div className="res-pill res-pill--ai royal-frame">
              <button
                type="button"
                className="res-pill__main"
                onClick={props.onOpenPacks ?? props.onOpenTopUp ?? props.onOpenShop}
                aria-label={`AI Credits · ${props.aiCredits}`}
                data-tip={isTh ? 'เครดิตคทา AI (แพ็กเสริม)' : 'AI Spell Credits'}
                data-tip-side="bottom"
              >
                <span className="res-icon res-icon--wand">
                  <WandSparkles size={14} aria-hidden="true" />
                </span>
                <span className="res-val num">{props.aiCredits.toLocaleString()}</span>
              </button>
              <button
                type="button"
                className="res-plus"
                onClick={props.onOpenPacks ?? props.onOpenTopUp ?? props.onOpenShop}
                aria-label={isTh ? 'ซื้อแพ็ก AI Credits' : 'Buy AI Credits'}
                data-tip={isTh ? 'ซื้อแพ็กเสริม' : 'Utility Packs'}
                data-tip-side="bottom"
              >
                <Plus size={12} strokeWidth={3} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className="royal-sq-btn royal-sq-btn--gear"
            onClick={props.onOpenMenu}
            aria-label={t('nav.menu')}
            data-tip={t('nav.menu')}
            data-tip-side="bottom"
          >
            <Settings size={19} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  )
}

/* ----------------------------------------------------------------------- */
/* Left Vertical Ornate Navigation Rail (Reference Image Left Menu)        */
/* ----------------------------------------------------------------------- */

export function LeftNavRail(props: {
  mode: ShellMode
  arenaOpen: boolean
  seasonOpen: boolean
  hasClaimableSeason?: boolean
  onNavigate: (target: NavTarget) => void
  onOpenSeasonPass: () => void
}) {
  const { t, lang } = usePrefs()
  const isTh = lang === 'th'
  return (
    <nav className="left-rail" aria-label={t('nav.label')}>
      {NAV_ITEMS.map(({ id, key, icon: Icon }) => {
        const active = !props.seasonOpen && isCurrent(id, props.mode, props.arenaOpen)
        return (
          <button
            key={id}
            type="button"
            className={`rail-btn ${active ? 'is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => props.onNavigate(id)}
          >
            <span className="rail-btn__icon">
              <Icon size={18} aria-hidden="true" />
            </span>
            <span className="rail-btn__label">{t(key)}</span>
          </button>
        )
      })}
      <button
        type="button"
        className={`rail-btn ${props.seasonOpen ? 'is-active' : ''}`}
        aria-pressed={props.seasonOpen}
        onClick={props.onOpenSeasonPass}
      >
        <span className="rail-btn__icon">
          <BookOpen size={18} aria-hidden="true" />
        </span>
        <span className="rail-btn__label">{isTh ? 'ภารกิจ' : 'Season'}</span>
        {props.hasClaimableSeason ? <span className="rail-pip" aria-label={isTh ? 'มีรางวัลรอรับ' : 'Reward ready'} /> : null}
      </button>
    </nav>
  )
}

/* ----------------------------------------------------------------------- */
/* Bottom-Right View Mode Switcher + Eye HUD Hide Toggle                   */
/* ----------------------------------------------------------------------- */

export function BottomRightBar(props: {
  mode: ShellMode
  buildDrawerOpen?: boolean
  hudHidden: boolean
  onToggleBuildDrawer?: () => void
  onJumpSky: () => void
  onJumpBuild: () => void
  onOpenMarket: () => void
  onToggleHudHidden: () => void
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'

  if (props.hudHidden) {
    return (
      <div className="view-bar view-bar--restore">
        <button
          type="button"
          className="royal-sq-btn royal-sq-btn--eye is-active"
          onClick={props.onToggleHudHidden}
          aria-label={isTh ? 'แสดงเมนูทั้งหมด' : 'Show HUD'}
          data-tip={isTh ? 'แสดงเมนูทั้งหมด' : 'Show HUD'}
          data-tip-side="left"
        >
          <EyeOff size={18} aria-hidden="true" />
        </button>
      </div>
    )
  }

  const showViewGroup = props.mode === 'build' || props.mode === 'sky' || props.mode === 'blitz'

  return (
    <div className="view-bar" role="toolbar" aria-label={isTh ? 'สลับมุมมอง' : 'View controls'}>
      {showViewGroup ? (
        <div className="view-bar__group royal-frame">
          {props.mode === 'sky' ? (
            <button type="button" className="view-bar__btn" onClick={props.onJumpBuild}>
              <Hammer size={15} aria-hidden="true" />
              <span>{isTh ? 'กลับสร้างเกาะ' : 'Build Mode'}</span>
            </button>
          ) : (
            <button type="button" className="view-bar__btn" onClick={props.onJumpSky}>
              <Castle size={15} aria-hidden="true" />
              <span>{isTh ? 'มุมมองอาณาจักร' : 'Kingdom View'}</span>
            </button>
          )}

          {props.mode === 'build' && props.onToggleBuildDrawer ? (
            <button
              type="button"
              className={`view-bar__btn ${props.buildDrawerOpen ? 'is-active' : ''}`}
              aria-pressed={props.buildDrawerOpen}
              onClick={props.onToggleBuildDrawer}
            >
              <Hammer size={15} aria-hidden="true" />
              <span>{isTh ? 'แบบแก้ไข' : 'Edit Drawer'}</span>
            </button>
          ) : (
            <button type="button" className="view-bar__btn" onClick={props.onOpenMarket}>
              <Store size={15} aria-hidden="true" />
              <span>{isTh ? 'ตลาดแปลน' : 'Market'}</span>
            </button>
          )}
        </div>
      ) : null}

      <button
        type="button"
        className="royal-sq-btn royal-sq-btn--eye"
        onClick={props.onToggleHudHidden}
        aria-label={isTh ? 'ซ่อน UI เพื่อชมเกาะ' : 'Hide HUD'}
        data-tip={isTh ? 'ซ่อนเมนูชมเกาะ' : 'Hide HUD'}
        data-tip-side="left"
      >
        <Eye size={18} aria-hidden="true" />
      </button>
    </div>
  )
}

/* ----------------------------------------------------------------------- */
/* Weather Picker                                                          */
/* ----------------------------------------------------------------------- */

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
        className="weather-btn royal-frame"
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
                  <Lock size={14} className="text-brass" aria-label={t('dock.locked')} />
                ) : w.id === value ? (
                  <Check size={15} className="text-brass" aria-hidden="true" />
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
  onSeasonPass?: () => void
  onMarketplace?: () => void
  onAdmin: () => void
  onLegal?: () => void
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
            {props.onSeasonPass ? (
              <button type="button" className="sheet-link" onClick={go(props.onSeasonPass)}>
                <Award size={18} aria-hidden="true" />
                Sky Season Pass
              </button>
            ) : null}
            {props.onMarketplace ? (
              <button type="button" className="sheet-link" onClick={go(props.onMarketplace)}>
                <Store size={18} aria-hidden="true" />
                {lang === 'th' ? 'ตลาดแบบแปลนเกาะ' : 'Blueprint Marketplace'}
              </button>
            ) : null}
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
            {props.onLegal ? (
              <button type="button" className="sheet-link" onClick={go(props.onLegal)}>
                <FileText size={18} aria-hidden="true" />
                {lang === 'th' ? 'นโยบาย (PDPA / ToS / คืนเงิน)' : 'Policies (PDPA / Terms / Refunds)'}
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
/* Bottom-Left Ornate Compass Dial + Quick Tools (Reference Bottom-Left)   */
/* ----------------------------------------------------------------------- */

export function CameraTools(props: {
  showTimeLapse: boolean
  timeLapseOpen: boolean
  autoOrbit: boolean
  lampTags: boolean
  tools?: ReactNode
  onTimeLapse: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
  onToggleOrbit: () => void
  onToggleTags: () => void
}) {
  const { t, reducedMotion } = usePrefs()
  return (
    <div className="bottom-left-hud" role="toolbar" aria-label={t('cam.group')}>
      {/* Ornate Circular Compass Medallion */}
      <div className="compass-dial">
        <button
          type="button"
          className="compass-dir compass-dir--n"
          onClick={props.onZoomIn}
          aria-label={t('cam.zoomIn')}
          data-tip={t('cam.zoomIn')}
        >
          <ChevronUp size={13} strokeWidth={2.6} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="compass-dir compass-dir--s"
          onClick={props.onZoomOut}
          aria-label={t('cam.zoomOut')}
          data-tip={t('cam.zoomOut')}
        >
          <ChevronDown size={13} strokeWidth={2.6} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`compass-dir compass-dir--w ${props.autoOrbit && !reducedMotion ? 'is-on' : ''}`}
          disabled={reducedMotion}
          onClick={props.onToggleOrbit}
          aria-pressed={props.autoOrbit && !reducedMotion}
          aria-label={t('cam.orbit')}
          data-tip={t('cam.orbit')}
        >
          <Rotate3d size={12} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`compass-dir compass-dir--e ${props.lampTags ? 'is-on' : ''}`}
          onClick={props.onToggleTags}
          aria-pressed={props.lampTags}
          aria-label={t('cam.tags')}
          data-tip={t('cam.tags')}
        >
          <Lightbulb size={12} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="compass-center"
          onClick={props.onReset}
          aria-label={t('cam.reset')}
          data-tip={t('cam.reset')}
        >
          <Castle size={20} aria-hidden="true" />
        </button>
      </div>

      {/* Adjacent Gold-Framed Square Quick Action Buttons */}
      <div className="quick-tools">
        {props.showTimeLapse ? (
          <IconButton
            label={t('cam.timelapse')}
            icon={History}
            pressed={props.timeLapseOpen}
            onClick={props.onTimeLapse}
            className="royal-tool-btn"
          />
        ) : null}
        {props.tools}
      </div>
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
