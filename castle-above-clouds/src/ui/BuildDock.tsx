import {
  Castle,
  Compass,
  Flame,
  Flower2,
  Mountain,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  Wind,
  X,
} from 'lucide-react'
import { useState } from 'react'
import {
  BUILDING_CATALOG,
  CASTLE_DECOR_CATALOG,
  type CatalogItem,
  LIGHT_CATALOG,
  LIVING_CATALOG,
  NATURE_CATALOG,
} from '../engine/catalog'
import { COLOR_PALETTE, ROOF_PALETTE } from '../engine/colors'
import { WORLD_QUOTAS } from '../sql/validator'
import type { WorldStats } from '../sql/types'

type DockTab = 'buildings' | 'nature' | 'castle_decor' | 'living' | 'lights' | 'islands'

interface BuildDockProps {
  stats: WorldStats
  activeItem: CatalogItem | null
  activeColor: string
  activeScale: number
  isMoving: boolean
  onSelectItem: (item: CatalogItem) => void
  onChangeColor: (color: string) => void
  onRotate: (deltaRad: number) => void
  onChangeScale: (scale: number) => void
  onCancelPlacement: () => void
  onAddIsland: () => void
  onConnectRoute: () => void
}

export function BuildDock({
  stats,
  activeItem,
  activeColor,
  activeScale,
  isMoving,
  onSelectItem,
  onChangeColor,
  onRotate,
  onChangeScale,
  onCancelPlacement,
  onAddIsland,
  onConnectRoute,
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
            : tab === 'lights'
              ? LIGHT_CATALOG
              : []

  const swatches = activeItem?.category === 'building' ? ROOF_PALETTE : COLOR_PALETTE

  return (
    <div className="build-dock-wrap">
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
              {swatches.map((s) => (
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
              <Castle size={14} /> ปราสาท & อาคาร
            </button>
            <button className={`dock-tab ${tab === 'nature' ? 'active' : ''}`} onClick={() => setTab('nature')}>
              <Flower2 size={14} /> ธรรมชาติแฟนตาซี
            </button>
            <button
              className={`dock-tab ${tab === 'castle_decor' ? 'active' : ''}`}
              onClick={() => setTab('castle_decor')}
            >
              <Sparkles size={14} /> ของแต่งปราสาท
            </button>
            <button className={`dock-tab ${tab === 'living' ? 'active' : ''}`} onClick={() => setTab('living')}>
              <Wind size={14} /> สิ่งมีชีวิต & เรือเหาะ
            </button>
            <button className={`dock-tab ${tab === 'lights' ? 'active' : ''}`} onClick={() => setTab('lights')}>
              <Flame size={14} /> แสงไฟ
            </button>
            <button className={`dock-tab ${tab === 'islands' ? 'active' : ''}`} onClick={() => setTab('islands')}>
              <Mountain size={14} /> เกาะ & เส้นทาง
            </button>
          </div>
          <div className="quota-text">
            อาคาร {stats.buildings}/{WORLD_QUOTAS.buildings} · ของแต่ง {stats.decorations}/{WORLD_QUOTAS.decorations} ·
            ไฟ {stats.lanterns}/{WORLD_QUOTAS.lanterns}
          </div>
        </div>

        {tab === 'islands' ? (
          <div className="dock-items">
            <button
              className="dock-item"
              onClick={onAddIsland}
              disabled={stats.islands >= WORLD_QUOTAS.islands}
              style={{ minWidth: 185 }}
            >
              <strong style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Plus size={14} /> เสกเกาะลอยฟ้าใหม่
              </strong>
              <span>
                ISLANDS {stats.islands}/{WORLD_QUOTAS.islands}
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
              const isSelected = activeItem?.category === item.category && activeItem?.kind === item.kind && !isMoving
              return (
                <button
                  key={`${item.category}:${item.kind}`}
                  className={`dock-item ${isSelected ? 'active' : ''}`}
                  onClick={() => onSelectItem(item)}
                  title={item.description}
                >
                  <strong>{item.thaiLabel}</strong>
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
