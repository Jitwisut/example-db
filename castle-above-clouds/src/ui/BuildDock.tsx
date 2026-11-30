import {
  Castle,
  Compass,
  Crown,
  Flame,
  Flower2,
  Lock,
  Mountain,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trophy,
  Wind,
  X,
} from 'lucide-react'
import { useState } from 'react'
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
import type { Challenge, WorldStats } from '../sql/types'
import { WORLD_QUOTAS } from '../sql/validator'

type DockTab = 'buildings' | 'nature' | 'castle_decor' | 'living' | 'legendary' | 'lights' | 'islands'

interface BuildDockProps {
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

export function BuildDock({
  stats,
  activeItem,
  activeColor,
  activeScale,
  isMoving,
  unlockedItems,
  challengeMode,
  onSelectItem,
  onChangeColor,
  onRotate,
  onChangeScale,
  onCancelPlacement,
  onAddIsland,
  onConnectRoute,
  onOpenShop,
  onExitChallengeMode,
  onOpenArena,
}: BuildDockProps) {
  const [tab, setTab] = useState<DockTab>('buildings')

  const items =
    tab === 'buildings'
      ? BUILDING_CATALOG
      : tab === 'nature'
        ? NATURE_CATALOG
        : tab === 'castle_decor'
          ? CASTLE_DECOR_CATALOG
          : tab === 'living'
            ? LIVING_CATALOG
            : tab === 'legendary'
              ? LEGENDARY_CATALOG
              : tab === 'lights'
                ? LIGHT_CATALOG
                : []

  const isBuilding = activeItem?.category === 'building'
  const bMax = challengeMode ? challengeMode.budget.maxBuildings : WORLD_QUOTAS.buildings
  const dMax = challengeMode ? challengeMode.budget.maxDecorations : WORLD_QUOTAS.decorations
  const lMax = challengeMode ? challengeMode.budget.maxLanterns : WORLD_QUOTAS.lanterns
  const iMax = challengeMode ? challengeMode.budget.maxIslands : WORLD_QUOTAS.islands

  return (
    <div className="build-dock-wrap">
      {challengeMode && (
        <div className="placement-strip glass-strong" style={{ borderColor: 'rgba(242,194,123,0.55)' }}>
          <Trophy size={14} color="#ffd85c" />
          <span style={{ color: 'var(--warm)', fontWeight: 500 }}>
            โหมดแข่ง: {challengeMode.thai_title}
          </span>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: stats.buildings > bMax || stats.decorations > dMax ? 'var(--danger)' : 'var(--ok)' }}>
            เกาะ {stats.islands}/{iMax} · อาคาร {stats.buildings}/{bMax} · ของแต่ง {stats.decorations}/{dMax} · ไฟ {stats.lanterns}/{lMax}
          </span>
          <button className="mini-btn" onClick={onOpenArena}>
            ส่งเข้าประกวด →
          </button>
          <button className="mini-btn" onClick={onExitChallengeMode}>
            <X size={12} />
          </button>
        </div>
      )}

      {activeItem && (
        <div className="placement-strip glass-strong">
          <span style={{ color: 'var(--warm)', fontWeight: 500 }}>
            {isMoving ? 'กำลังย้าย:' : 'กำลังวาง:'} {activeItem.thaiLabel}
          </span>
          <span style={{ color: 'var(--muted)', fontSize: 11 }}>
            คลิกบนพื้นเกาะเพื่อวาง · กด R หมุน · คลิกขวายกเลิก
          </span>

          <div className="btn-row">
            <button className="mini-btn" onClick={() => onRotate(-Math.PI / 12)} title="หมุนซ้าย">
              <RotateCcw size={13} /> -15°
            </button>
            <button className="mini-btn" onClick={() => onRotate(Math.PI / 12)} title="หมุนขวา (R)">
              <RotateCw size={13} /> +15°
            </button>
          </div>

          {!isMoving && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--muted)' }}>
              ขนาด
              <input
                type="range"
                min={0.6}
                max={1.7}
                step={0.1}
                value={activeScale}
                onChange={(e) => onChangeScale(Number(e.target.value))}
                style={{ width: 64 }}
              />
            </label>
          )}

          {!isMoving && (
            <div className="swatch-row">
              {isBuilding
                ? ROOF_PALETTE.map((s) => {
                    const unlocked = isItemUnlocked(s.lockedKey, unlockedItems)
                    return (
                      <button
                        key={s.id}
                        className={`swatch-btn ${activeColor === s.id ? 'active' : ''}`}
                        style={{ '--c': s.hex, opacity: unlocked ? 1 : 0.4 } as React.CSSProperties}
                        title={unlocked ? s.label : `${s.label} (ปลดล็อกในร้าน Stardust)`}
                        onClick={() => (unlocked ? onChangeColor(s.id) : onOpenShop())}
                      />
                    )
                  })
                : COLOR_PALETTE.map((s) => (
                    <button
                      key={s.id}
                      className={`swatch-btn ${activeColor === s.id ? 'active' : ''}`}
                      style={{ '--c': s.hex } as React.CSSProperties}
                      title={s.label}
                      onClick={() => onChangeColor(s.id)}
                    />
                  ))}
            </div>
          )}

          <button className="mini-btn danger" onClick={onCancelPlacement}>
            <X size={13} /> ยกเลิก
          </button>
        </div>
      )}

      <div className="build-dock glass">
        <div className="dock-tabs">
          <div className="dock-tab-list" role="tablist">
            <button className={`dock-tab ${tab === 'buildings' ? 'active' : ''}`} onClick={() => setTab('buildings')}>
              <Castle size={14} /> ปราสาท
            </button>
            <button className={`dock-tab ${tab === 'nature' ? 'active' : ''}`} onClick={() => setTab('nature')}>
              <Flower2 size={14} /> ธรรมชาติ
            </button>
            <button
              className={`dock-tab ${tab === 'castle_decor' ? 'active' : ''}`}
              onClick={() => setTab('castle_decor')}
            >
              <Sparkles size={14} /> ของแต่ง
            </button>
            <button className={`dock-tab ${tab === 'living' ? 'active' : ''}`} onClick={() => setTab('living')}>
              <Wind size={14} /> มีชีวิต
            </button>
            <button
              className={`dock-tab ${tab === 'legendary' ? 'active' : ''}`}
              style={tab === 'legendary' ? undefined : { color: '#ffd878' }}
              onClick={() => setTab('legendary')}
            >
              <Crown size={14} /> Legendary ✨
            </button>
            <button className={`dock-tab ${tab === 'lights' ? 'active' : ''}`} onClick={() => setTab('lights')}>
              <Flame size={14} /> แสงไฟ
            </button>
            <button className={`dock-tab ${tab === 'islands' ? 'active' : ''}`} onClick={() => setTab('islands')}>
              <Mountain size={14} /> เกาะ
            </button>
          </div>
          <div className="quota-text">
            อาคาร {stats.buildings}/{bMax} · ของแต่ง {stats.decorations}/{dMax} · ไฟ {stats.lanterns}/{lMax}
          </div>
        </div>

        {tab === 'islands' ? (
          <div className="dock-items">
            <button
              className="dock-item"
              onClick={onAddIsland}
              disabled={stats.islands >= iMax}
              style={{ minWidth: 185 }}
            >
              <strong style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Plus size={14} /> เสกเกาะลอยฟ้าใหม่
              </strong>
              <span>
                ISLANDS {stats.islands}/{iMax}
              </span>
            </button>
            <button
              className="dock-item"
              onClick={onConnectRoute}
              disabled={stats.islands < 2 || stats.routes >= WORLD_QUOTAS.routes}
              style={{ minWidth: 200 }}
            >
              <strong style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Compass size={14} /> เชื่อมเส้นทางตะเกียงระหว่างเกาะ
              </strong>
              <span>
                ROUTES {stats.routes}/{WORLD_QUOTAS.routes}
              </span>
            </button>
          </div>
        ) : (
          <div className="dock-items">
            {items.map((item) => {
              const unlocked = isItemUnlocked(item.lockedKey, unlockedItems)
              const cosmetic = item.lockedKey ? getCosmeticByKey(item.lockedKey) : undefined
              const isSelected = activeItem?.category === item.category && activeItem?.kind === item.kind && !isMoving
              return (
                <button
                  key={`${item.category}:${item.kind}`}
                  className={`dock-item ${isSelected ? 'active' : ''}`}
                  style={unlocked ? undefined : { opacity: 0.72, borderColor: 'rgba(242,194,123,0.3)' }}
                  onClick={() => (unlocked ? onSelectItem(item) : onOpenShop())}
                  title={unlocked ? item.description : `ปลดล็อกในร้าน Stardust (${cosmetic?.cost ?? 0} ✨)`}
                >
                  <strong style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {!unlocked && <Lock size={11} color="#ffd878" />}
                    {item.thaiLabel}
                  </strong>
                  <span>{unlocked ? item.label : `🔒 ${cosmetic?.cost ?? 0} ✨ Stardust`}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
