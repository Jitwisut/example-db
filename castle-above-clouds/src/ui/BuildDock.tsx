import {
  Castle,
  Crown,
  Flame,
  Flower2,
  Link2,
  Lock,
  Mountain,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trophy,
  Wind,
  X,
  type LucideIcon,
} from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { getCosmeticByKey, isItemUnlocked } from '../domain/cosmetics'
import {
  BUILDING_CATALOG,
  CASTLE_DECOR_CATALOG,
  type CatalogItem,
  LEGENDARY_CATALOG,
  LIGHT_CATALOG,
  LIVING_CATALOG,
  NATURE_CATALOG,
} from '../engine/catalog'
import { COLOR_PALETTE, ROOF_PALETTE } from '../engine/colors'
import { catalogDescription, catalogName, challengeTitle } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { Challenge, WorldStats } from '../sql/types'
import { WORLD_QUOTAS } from '../sql/validator'
import { IconButton, Swatches, useBottomInset } from './kit'

type DockTab = 'buildings' | 'nature' | 'castle_decor' | 'living' | 'legendary' | 'lights' | 'islands'

const TABS: { id: DockTab; icon: LucideIcon }[] = [
  { id: 'buildings', icon: Castle },
  { id: 'nature', icon: Flower2 },
  { id: 'castle_decor', icon: Sparkles },
  { id: 'living', icon: Wind },
  { id: 'legendary', icon: Crown },
  { id: 'lights', icon: Flame },
  { id: 'islands', icon: Mountain },
]

const CATALOG_BY_TAB: Record<Exclude<DockTab, 'islands'>, CatalogItem[]> = {
  buildings: BUILDING_CATALOG,
  nature: NATURE_CATALOG,
  castle_decor: CASTLE_DECOR_CATALOG,
  living: LIVING_CATALOG,
  legendary: LEGENDARY_CATALOG,
  lights: LIGHT_CATALOG,
}

interface BuildDockProps {
  stats: WorldStats
  activeItem: CatalogItem | null
  activeColor: string
  activeScale: number
  isMoving: boolean
  unlockedItems: readonly string[]
  challengeMode: Challenge | null
  tools: ReactNode
  onSelectItem: (item: CatalogItem) => void
  onChangeColor: (color: string) => void
  onRotate: (deltaRad: number) => void
  onChangeScale: (scale: number) => void
  onCancelPlacement: () => void
  onAddIsland: () => void
  onConnectRoute: () => void
  onOpenShop: () => void
  onExitChallengeMode: () => void
  onOpenArena: () => void
}

export function BuildDock(props: BuildDockProps) {
  const { stats, activeItem, isMoving, challengeMode } = props
  const { t, lang } = usePrefs()
  const [tab, setTab] = useState<DockTab>('buildings')
  const wrapRef = useRef<HTMLDivElement | null>(null)
  useBottomInset(wrapRef)

  const limits = {
    buildings: challengeMode ? challengeMode.budget.maxBuildings : WORLD_QUOTAS.buildings,
    decorations: challengeMode ? challengeMode.budget.maxDecorations : WORLD_QUOTAS.decorations,
    lanterns: challengeMode ? challengeMode.budget.maxLanterns : WORLD_QUOTAS.lanterns,
    islands: challengeMode ? challengeMode.budget.maxIslands : WORLD_QUOTAS.islands,
  }

  // The quota that matters for the open category
  const quota: { key: TKey; used: number; max: number } =
    tab === 'buildings'
      ? { key: 'dock.quota.buildings', used: stats.buildings, max: limits.buildings }
      : tab === 'lights'
        ? { key: 'dock.quota.lanterns', used: stats.lanterns, max: limits.lanterns }
        : tab === 'islands'
          ? { key: 'dock.quota.islands', used: stats.islands, max: limits.islands }
          : { key: 'dock.quota.decorations', used: stats.decorations, max: limits.decorations }

  const overBudget =
    stats.buildings > limits.buildings ||
    stats.decorations > limits.decorations ||
    stats.lanterns > limits.lanterns ||
    stats.islands > limits.islands

  const isBuilding = activeItem?.category === 'building'
  const colorOptions = isBuilding
    ? ROOF_PALETTE.map((s) => ({
        id: s.id,
        hex: s.hex,
        name: t(`roof.${s.id}` as TKey),
        locked: !isItemUnlocked(s.lockedKey, props.unlockedItems),
      }))
    : COLOR_PALETTE.map((s) => ({ id: s.id, hex: s.hex, name: t(`color.${s.id}` as TKey) }))

  return (
    <div className="dock-wrap" ref={wrapRef}>
      {challengeMode ? (
        <div className="strip strip--contest panel" role="status">
          <span className="strip__title">
            <Trophy size={15} className="text-brass" aria-hidden="true" />
            {t('contest.mode')}: {challengeTitle(challengeMode, lang)}
          </span>
          <span className={`chip ${overBudget ? 'chip--danger' : 'chip--ok'}`}>
            {overBudget ? t('contest.overBudget') : t('contest.withinBudget')}
          </span>
          <span className="strip__hint num">
            {t('dock.quota.islands')} {stats.islands}/{limits.islands} · {t('dock.quota.buildings')} {stats.buildings}/
            {limits.buildings} · {t('dock.quota.decorations')} {stats.decorations}/{limits.decorations} ·{' '}
            {t('dock.quota.lanterns')} {stats.lanterns}/{limits.lanterns}
          </span>
          <button type="button" className="btn btn--sm btn--primary" onClick={props.onOpenArena}>
            {t('contest.submit')}
          </button>
          <IconButton label={t('contest.exit')} icon={X} size="sm" ghost onClick={props.onExitChallengeMode} />
        </div>
      ) : null}

      {activeItem ? (
        <div className="strip panel" role="status" aria-live="polite">
          <span className="strip__title">
            {isMoving ? t('place.moving') : t('place.placing')}: {catalogName(activeItem, lang)}
          </span>
          <span className="strip__hint">{t('place.hint')}</span>
          <div className="row">
            <IconButton label={t('place.rotateLeft')} icon={RotateCcw} size="sm" onClick={() => props.onRotate(-Math.PI / 12)} />
            <IconButton label={t('place.rotateRight')} icon={RotateCw} size="sm" onClick={() => props.onRotate(Math.PI / 12)} />
          </div>
          {!isMoving ? (
            <>
              <label className="row" style={{ gap: '0.5rem', fontSize: 'var(--fs-sm)' }}>
                <span className="muted">{t('place.size')}</span>
                <input
                  type="range"
                  className="range"
                  style={{ width: '6rem' }}
                  min={0.6}
                  max={1.7}
                  step={0.1}
                  value={props.activeScale}
                  onChange={(e) => props.onChangeScale(Number(e.target.value))}
                />
                <span className="num muted">{props.activeScale.toFixed(1)}×</span>
              </label>
              <Swatches
                label={t('place.color')}
                options={colorOptions}
                value={props.activeColor}
                onChange={props.onChangeColor}
                onLocked={props.onOpenShop}
                lockedHint={t('dock.locked')}
              />
            </>
          ) : null}
          <button type="button" className="btn btn--sm btn--ghost" onClick={props.onCancelPlacement}>
            <X size={15} aria-hidden="true" /> {t('common.cancel')}
          </button>
        </div>
      ) : null}

      <section className="dock panel" aria-label={t('dock.label')}>
        <div className="dock__head">
          <div className="tabs" role="tablist" aria-label={t('dock.tabs')}>
            {TABS.map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`dock-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="dock-panel"
                className="tab"
                onClick={() => setTab(id)}
              >
                <Icon size={16} aria-hidden="true" />
                {t(`dock.tab.${id}` as TKey)}
              </button>
            ))}
          </div>
          <div className="dock__tools" role="toolbar" aria-label={t('tool.group')}>
            {props.tools}
          </div>
        </div>

        <div className="dock__body">
          <div className="dock__items" id="dock-panel" role="tabpanel" aria-labelledby={`dock-tab-${tab}`}>
            {tab === 'islands' ? (
              <>
                <button
                  type="button"
                  className="dock-item dock-item--wide"
                  onClick={props.onAddIsland}
                  disabled={stats.islands >= limits.islands}
                >
                  <span className="dock-item__name">
                    <Plus size={15} aria-hidden="true" /> {t('dock.addIsland')}
                  </span>
                  <span className="dock-item__sub">
                    {stats.islands >= limits.islands
                      ? t('dock.limitReached')
                      : `${t('dock.quota.islands')} ${stats.islands}/${limits.islands}`}
                  </span>
                </button>
                <button
                  type="button"
                  className="dock-item dock-item--wide"
                  onClick={props.onConnectRoute}
                  disabled={stats.islands < 2 || stats.routes >= WORLD_QUOTAS.routes}
                >
                  <span className="dock-item__name">
                    <Link2 size={15} aria-hidden="true" /> {t('dock.connectRoute')}
                  </span>
                  <span className="dock-item__sub">
                    {stats.islands < 2
                      ? t('dock.needTwoIslands')
                      : `${t('dock.quota.routes')} ${stats.routes}/${WORLD_QUOTAS.routes}`}
                  </span>
                </button>
              </>
            ) : (
              CATALOG_BY_TAB[tab].map((item) => {
                const unlocked = isItemUnlocked(item.lockedKey, props.unlockedItems)
                const cost = item.lockedKey ? getCosmeticByKey(item.lockedKey)?.cost ?? 0 : 0
                const selected = activeItem?.category === item.category && activeItem?.kind === item.kind && !isMoving
                const desc = catalogDescription(item, lang)
                return (
                  <button
                    key={`${item.category}:${item.kind}`}
                    type="button"
                    className={`dock-item ${unlocked ? '' : 'is-locked'}`}
                    aria-pressed={selected}
                    title={unlocked ? desc : `${desc} — ${t('dock.locked')}`}
                    onClick={() => (unlocked ? props.onSelectItem(item) : props.onOpenShop())}
                  >
                    <span className="dock-item__name">
                      {!unlocked ? <Lock size={13} className="text-brass" aria-label={t('dock.locked')} /> : null}
                      {catalogName(item, lang)}
                    </span>
                    {!unlocked ? (
                      <span className="dock-item__sub row" style={{ gap: '0.3rem' }}>
                        <Sparkles size={12} aria-hidden="true" /> <span className="num">{cost}</span>
                      </span>
                    ) : null}
                  </button>
                )
              })
            )}
          </div>

          <div className="quota" aria-live="polite">
            <div className="quota__label">
              <span>{t(quota.key)}</span>
              <span className="num">
                {quota.used}/{quota.max}
              </span>
            </div>
            <div className={`meter ${quota.used >= quota.max ? 'is-full' : ''}`} aria-hidden="true">
              <span style={{ width: `${Math.min(100, (quota.used / Math.max(1, quota.max)) * 100)}%` }} />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
