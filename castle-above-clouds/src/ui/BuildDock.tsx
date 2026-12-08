import {
  Castle,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Flower2,
  Gem,
  Link2,
  Lock,
  Mountain,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Trophy,
  Wind,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { getCosmeticByKey, isItemUnlocked } from '../domain/cosmetics'
import {
  ALL_CATALOG_ITEMS,
  BUILDING_CATALOG,
  CASTLE_DECOR_CATALOG,
  type CatalogItem,
  LEGENDARY_CATALOG,
  LIGHT_CATALOG,
  LIVING_CATALOG,
  NATURE_CATALOG,
} from '../engine/catalog'
import { getCachedCatalogThumbnail, renderCatalogThumbnail } from '../engine/catalogThumbnails'
import { COLOR_PALETTE, ROOF_PALETTE } from '../engine/colors'
import { catalogDescription, catalogName, challengeTitle } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { Challenge, WorldStats } from '../sql/types'
import { WORLD_QUOTAS } from '../sql/validator'
import { IconButton, Swatches } from './kit'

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

function CatalogThumb({ item, colorOverride }: { item: CatalogItem; colorOverride?: string }) {
  const [src, setSrc] = useState<string | null>(() => getCachedCatalogThumbnail(item, colorOverride))

  useEffect(() => {
    const cached = getCachedCatalogThumbnail(item, colorOverride)
    if (cached) {
      setSrc(cached)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      const rendered = renderCatalogThumbnail(item, colorOverride)
      if (!cancelled && rendered) setSrc(rendered)
    }, 12)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [item, colorOverride])

  if (src) {
    return <img className="build-card__img" src={src} alt="" draggable={false} />
  }
  return (
    <span className="build-card__fallback" aria-hidden="true">
      <Castle size={26} />
    </span>
  )
}

interface BuildDockProps {
  open?: boolean
  onToggleOpen?: () => void
  stats: WorldStats
  activeItem: CatalogItem | null
  activeColor: string
  activeScale: number
  isMoving: boolean
  unlockedItems: readonly string[]
  challengeMode: Challenge | null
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
  const { stats, activeItem, isMoving, challengeMode, open = true } = props
  const { t, lang } = usePrefs()
  const isTh = lang === 'th'
  const [tab, setTab] = useState<DockTab>('buildings')
  const [searchQuery, setSearchQuery] = useState('')
  const [previewItem, setPreviewItem] = useState<CatalogItem>(BUILDING_CATALOG[0])

  const trimmedQuery = searchQuery.trim().toLowerCase()
  const visibleItems = useMemo(() => {
    if (!trimmedQuery) {
      return tab === 'islands' ? [] : CATALOG_BY_TAB[tab]
    }
    return ALL_CATALOG_ITEMS.filter((item) => {
      const hay = `${item.thaiLabel} ${item.label} ${item.kind} ${item.description}`.toLowerCase()
      return hay.includes(trimmedQuery)
    })
  }, [tab, trimmedQuery])

  const focusedItem = activeItem ?? previewItem

  const limits = {
    buildings: challengeMode ? challengeMode.budget.maxBuildings : WORLD_QUOTAS.buildings,
    decorations: challengeMode ? challengeMode.budget.maxDecorations : WORLD_QUOTAS.decorations,
    lanterns: challengeMode ? challengeMode.budget.maxLanterns : WORLD_QUOTAS.lanterns,
    islands: challengeMode ? challengeMode.budget.maxIslands : WORLD_QUOTAS.islands,
  }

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
    <>
      {/* Top-center floating Contest Mode & Active Placement Control Strip */}
      <div className="top-strips">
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
          <div className="strip strip--placing panel" role="status" aria-live="polite">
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
                <label className="row" style={{ gap: '0.4rem', fontSize: 'var(--fs-xs)' }}>
                  <span className="muted">{t('place.size')}</span>
                  <input
                    type="range"
                    className="range"
                    style={{ width: '5rem' }}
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
              <X size={14} aria-hidden="true" /> {t('common.cancel')}
            </button>
          </div>
        ) : null}
      </div>

      {/* Right-Side Collapsible Parchment Build Drawer (Reference Image Right Panel) */}
      <aside
        className={`build-drawer-wrap ${open ? 'is-open' : 'is-collapsed'}`}
        aria-label={t('dock.label')}
      >
        {props.onToggleOpen ? (
          <button
            type="button"
            className="build-drawer__handle"
            onClick={props.onToggleOpen}
            aria-expanded={open}
            aria-label={open ? (isTh ? 'พับแผงก่อสร้าง' : 'Collapse build panel') : (isTh ? 'เปิดแผงก่อสร้าง' : 'Expand build panel')}
            data-tip={open ? (isTh ? 'พับเก็บ' : 'Hide') : (isTh ? 'เปิดก่อสร้าง' : 'Build')}
            data-tip-side="left"
          >
            {open ? <ChevronRight size={18} aria-hidden="true" /> : <ChevronLeft size={18} aria-hidden="true" />}
          </button>
        ) : null}

        <section className="build-drawer parchment-panel">
          {/* Ornate Overlapping Dark-Slate Header Banner */}
          <div className="build-drawer__banner">
            <span>{isTh ? 'ก่อสร้าง' : 'Build'}</span>
          </div>

          {/* Category Icon Tabs (Active = Royal Crimson) */}
          <div className="build-tabs" role="tablist" aria-label={t('dock.tabs')}>
            {TABS.map(({ id, icon: Icon }) => {
              const label = t(`dock.tab.${id}` as TKey)
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`dock-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls="dock-panel"
                  aria-label={label}
                  data-tip={label}
                  data-tip-side="bottom"
                  className="build-tab"
                  onClick={() => setTab(id)}
                >
                  <Icon size={17} aria-hidden="true" />
                </button>
              )
            })}
          </div>

          {/* Compact Catalog Search Input (searches across all 65 items in TH/EN) */}
          <div className="build-search-wrap">
            <Search size={13} className="build-search__icon" aria-hidden="true" />
            <input
              type="search"
              className="build-search__input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isTh ? 'ค้นหาไอเทม (เช่น วิหาร, เจดีย์, บ่อน้ำ...)' : 'Search items (e.g. cathedral, pond...)'}
              aria-label={isTh ? 'ค้นหาสิ่งปลูกสร้างและของตกแต่ง' : 'Search buildings and decorations'}
            />
            {searchQuery ? (
              <button
                type="button"
                className="build-search__clear"
                onClick={() => setSearchQuery('')}
                aria-label={isTh ? 'ล้างคำค้นหา' : 'Clear search'}
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {/* Category Label + Quota Progress Strip */}
          <div className="build-meta-row">
            <span className="build-meta-row__cat">
              {trimmedQuery
                ? isTh
                  ? `ผลการค้นหา (${visibleItems.length})`
                  : `Results (${visibleItems.length})`
                : `${t(`dock.tab.${tab}` as TKey)}${tab !== 'islands' ? ` (${CATALOG_BY_TAB[tab].length})` : ''}`}
            </span>
            <span className={`build-meta-row__quota num ${quota.used >= quota.max ? 'is-full' : ''}`}>
              {quota.used}/{quota.max}
            </span>
          </div>

          {/* 3-Column 3D Thumbnail Grid */}
          <div className="build-grid-scroll" id="dock-panel" role="tabpanel" aria-labelledby={`dock-tab-${tab}`}>
            {tab === 'islands' && !trimmedQuery ? (
              <div className="build-islands-list">
                <button
                  type="button"
                  className="build-island-action"
                  onClick={props.onAddIsland}
                  disabled={stats.islands >= limits.islands}
                >
                  <span className="build-island-action__icon">
                    <Plus size={18} aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="build-island-action__title">{t('dock.addIsland')}</strong>
                    <span className="build-island-action__sub">
                      {stats.islands >= limits.islands
                        ? t('dock.limitReached')
                        : `${t('dock.quota.islands')} ${stats.islands}/${limits.islands}`}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="build-island-action"
                  onClick={props.onConnectRoute}
                  disabled={stats.islands < 2 || stats.routes >= WORLD_QUOTAS.routes}
                >
                  <span className="build-island-action__icon">
                    <Link2 size={18} aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="build-island-action__title">{t('dock.connectRoute')}</strong>
                    <span className="build-island-action__sub">
                      {stats.islands < 2
                        ? t('dock.needTwoIslands')
                        : `${t('dock.quota.routes')} ${stats.routes}/${WORLD_QUOTAS.routes}`}
                    </span>
                  </span>
                </button>
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="build-search-empty">
                {isTh ? 'ไม่พบไอเทมที่ตรงกับคำค้นหา' : 'No matching items found'}
              </div>
            ) : (
              <div className="build-grid">
                {visibleItems.map((item) => {
                  const unlocked = isItemUnlocked(item.lockedKey, props.unlockedItems)
                  const cosmetic = item.lockedKey ? getCosmeticByKey(item.lockedKey) : undefined
                  const cost = cosmetic?.cost ?? 0
                  const isGems = cosmetic?.currency === 'gems'
                  const isPlacingThis =
                    activeItem?.category === item.category && activeItem?.kind === item.kind && !isMoving
                  const isFocused =
                    isPlacingThis ||
                    (!activeItem && previewItem.category === item.category && previewItem.kind === item.kind)
                  const desc = catalogDescription(item, lang)

                  return (
                    <button
                      key={`${item.category}:${item.kind}`}
                      type="button"
                      className={`build-card ${isFocused ? 'is-selected' : ''} ${unlocked ? '' : 'is-locked'}`}
                      aria-pressed={isPlacingThis}
                      title={unlocked ? desc : `${desc} — ${t('dock.locked')}`}
                      onClick={() => {
                        if (!unlocked) {
                          props.onOpenShop()
                          return
                        }
                        setPreviewItem(item)
                        props.onSelectItem(item)
                      }}
                    >
                      <div className="build-card__thumb">
                        <CatalogThumb item={item} colorOverride={isPlacingThis ? props.activeColor : undefined} />
                        {!unlocked ? (
                          <span className="build-card__lock">
                            <Lock size={11} aria-hidden="true" />
                            {isGems ? <Gem size={10} aria-hidden="true" /> : <Sparkles size={10} aria-hidden="true" />}
                            <span className="num">{cost}</span>
                          </span>
                        ) : null}
                      </div>
                      <span className="build-card__name">{catalogName(item, lang)}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Parchment Drawer Footer: "กำลังเลือก : <Item>" + Royal Crimson "วาง" CTA */}
          <footer className="build-drawer__foot">
            <div className="build-drawer__sel">
              <span className="build-drawer__sel-label">{isTh ? 'กำลังเลือก :' : 'Selected:'}</span>
              <strong className="build-drawer__sel-name">
                {tab === 'islands'
                  ? isTh
                    ? 'จัดการเกาะลอยฟ้า'
                    : 'Floating Islands'
                  : catalogName(focusedItem, lang)}
              </strong>
            </div>

            {tab === 'islands' ? (
              <button
                type="button"
                className="btn btn--primary build-place-cta"
                disabled={stats.islands >= limits.islands}
                onClick={props.onAddIsland}
              >
                {isTh ? 'เพิ่มเกาะ' : 'Add Isle'}
              </button>
            ) : activeItem ? (
              <button
                type="button"
                className="btn btn--primary build-place-cta"
                onClick={props.onCancelPlacement}
              >
                {isTh ? 'เสร็จสิ้น' : 'Done'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--primary build-place-cta"
                onClick={() => {
                  const unlocked = isItemUnlocked(focusedItem.lockedKey, props.unlockedItems)
                  if (!unlocked) props.onOpenShop()
                  else props.onSelectItem(focusedItem)
                }}
              >
                {isTh ? 'วาง' : 'Place'}
              </button>
            )}
          </footer>
        </section>
      </aside>
    </>
  )
}
