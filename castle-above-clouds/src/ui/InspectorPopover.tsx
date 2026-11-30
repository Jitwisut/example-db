import { Flame, Lightbulb, Move, RotateCw, Trash2, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { isItemUnlocked } from '../domain/cosmetics'
import { COLOR_PALETTE, ROOF_PALETTE, lightColor } from '../engine/colors'
import type { EntitySelection, GuestLantern, WorldSnapshot } from '../sql/types'

interface InspectorPopoverProps {
  selection: EntitySelection | null
  guestLantern: GuestLantern | null
  snapshot: WorldSnapshot | null
  readOnly: boolean
  canDeleteGuestLantern: boolean
  unlockedItems: readonly string[]
  onOpenShop: () => void
  onClose: () => void
  onStartMove: (sel: EntitySelection) => void
  onRotateEntity: (sel: EntitySelection, deltaRad: number) => void
  onChangeBuildingRoof: (id: number, color: string) => void
  onToggleBuildingOccupied: (id: number, occupied: number) => void
  onRenameBuilding: (id: number, name: string) => void
  onAddResident: (buildingId: number, name: string, occupation: string) => void
  onAddBuildingLantern: (buildingId: number, color: string) => void
  onChangeDecorationColor: (id: number, color: string) => void
  onChangeDecorationScale: (id: number, scale: number) => void
  onUpdateLantern: (id: number, patch: { color?: string; brightness?: number; active?: number }) => void
  onUpdateIsland: (id: number, patch: { name?: string; altitude?: number; radius?: number }) => void
  onDeleteEntity: (sel: EntitySelection) => void
  onDeleteGuestLantern: (lanternId: string) => void
}

export function InspectorPopover(props: InspectorPopoverProps) {
  const { selection, guestLantern, snapshot, readOnly } = props
  const [resName, setResName] = useState('')
  const [resJob, setResJob] = useState('stargazer')

  if (guestLantern) {
    const hex = lightColor(guestLantern.color).hex
    return (
      <aside className="inspector-card glass-strong">
        <div className="inspector-head">
          <div>
            <div className="inspector-kicker" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <i className="sw" style={{ '--c': hex } as React.CSSProperties} /> GUEST LANTERN
            </div>
            <h3 className="inspector-title">{guestLantern.author_name}</h3>
          </div>
          <button className="mini-btn" onClick={props.onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65, color: 'var(--ink)' }}>
          “{guestLantern.message}”
        </p>
        <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--muted)' }}>
          {new Date(guestLantern.created_at).toLocaleString('th-TH')}
        </div>
        {props.canDeleteGuestLantern && (
          <button className="mini-btn danger" onClick={() => props.onDeleteGuestLantern(guestLantern.id)}>
            <Trash2 size={13} /> ลบโคมเยี่ยมเยียนนี้
          </button>
        )}
      </aside>
    )
  }

  if (!selection || !snapshot) return null

  if (selection.table === 'buildings') {
    const b = snapshot.buildings.find((x) => x.id === selection.id)
    if (!b) return null
    const residents = snapshot.residents.filter((r) => r.building_id === b.id)
    const lanterns = snapshot.lanterns.filter((l) => l.building_id === b.id)

    return (
      <aside className="inspector-card glass-strong">
        <div className="inspector-head">
          <div>
            <div className="inspector-kicker">
              BUILDINGS · #{b.id} · {b.type.toUpperCase()}
            </div>
            <h3 className="inspector-title">{b.name}</h3>
          </div>
          <button className="mini-btn" onClick={props.onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        {!readOnly && (
          <>
            <div>
              <label className="field-label">ชื่ออาคาร</label>
              <input
                className="text-input"
                defaultValue={b.name}
                key={`bname-${b.id}-${b.name}`}
                onBlur={(e) => {
                  const v = e.target.value.trim()
                  if (v && v !== b.name) props.onRenameBuilding(b.id, v)
                }}
              />
            </div>

            <div className="btn-row">
              <button className="mini-btn" onClick={() => props.onStartMove(selection)}>
                <Move size={13} /> ย้ายตำแหน่ง
              </button>
              <button className="mini-btn" onClick={() => props.onRotateEntity(selection, Math.PI / 6)}>
                <RotateCw size={13} /> หมุน 30°
              </button>
              <button
                className="mini-btn"
                onClick={() => props.onToggleBuildingOccupied(b.id, b.occupied ? 0 : 1)}
              >
                <Lightbulb size={13} /> {b.occupied ? 'ปิดไฟหน้าต่าง' : 'เปิดไฟหน้าต่าง'}
              </button>
            </div>

            <div>
              <label className="field-label">สีหลังคา ({b.roof_color})</label>
              <div className="swatch-row">
                {ROOF_PALETTE.map((c) => {
                  const unlocked = isItemUnlocked(c.lockedKey, props.unlockedItems)
                  return (
                    <button
                      key={c.id}
                      className={`swatch-btn ${b.roof_color === c.id ? 'active' : ''}`}
                      style={{ '--c': c.hex, opacity: unlocked ? 1 : 0.38 } as React.CSSProperties}
                      title={unlocked ? c.label : `${c.label} (ปลดล็อกในร้าน Stardust)`}
                      onClick={() => (unlocked ? props.onChangeBuildingRoof(b.id, c.id) : props.onOpenShop())}
                    />
                  )
                })}
              </div>
            </div>

            <div>
              <label className="field-label">ตะเกียงประจำอาคาร ({lanterns.length})</label>
              <button className="mini-btn" onClick={() => props.onAddBuildingLantern(b.id, 'warm')}>
                <Flame size={13} /> แขวนตะเกียงเพิ่มบนตึกนี้
              </button>
            </div>

            <div>
              <label className="field-label">ผู้อยู่อาศัย ({residents.length} คน = หน้าต่างสว่าง)</label>
              {residents.length > 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', marginBottom: 6 }}>
                  {residents.map((r) => `${r.name} (${r.occupation})`).join(', ')}
                </div>
              )}
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="text-input"
                  placeholder="ชื่อชาวเมือง..."
                  value={resName}
                  onChange={(e) => setResName(e.target.value)}
                />
                <button
                  className="mini-btn"
                  onClick={() => {
                    if (!resName.trim()) return
                    props.onAddResident(b.id, resName.trim(), resJob)
                    setResName('')
                  }}
                >
                  <UserPlus size={13} />
                </button>
              </div>
              <input
                className="text-input"
                style={{ marginTop: 4, fontSize: 11 }}
                placeholder="อาชีพ (เช่น astronomer, baker)"
                value={resJob}
                onChange={(e) => setResJob(e.target.value)}
              />
            </div>

            <button className="mini-btn danger" onClick={() => props.onDeleteEntity(selection)}>
              <Trash2 size={13} /> รื้ออาคารนี้
            </button>
          </>
        )}
      </aside>
    )
  }

  if (selection.table === 'decorations') {
    const d = snapshot.decorations.find((x) => x.id === selection.id)
    if (!d) return null
    return (
      <aside className="inspector-card glass-strong">
        <div className="inspector-head">
          <div>
            <div className="inspector-kicker">DECORATIONS · #{d.id}</div>
            <h3 className="inspector-title">{d.kind.replace(/_/g, ' ')}</h3>
          </div>
          <button className="mini-btn" onClick={props.onClose}>
            <X size={14} />
          </button>
        </div>

        {!readOnly && (
          <>
            <div className="btn-row">
              <button className="mini-btn" onClick={() => props.onStartMove(selection)}>
                <Move size={13} /> ย้ายตำแหน่ง
              </button>
              <button className="mini-btn" onClick={() => props.onRotateEntity(selection, Math.PI / 6)}>
                <RotateCw size={13} /> หมุน 30°
              </button>
            </div>

            <div>
              <label className="field-label">ขนาด ({d.scale.toFixed(1)}x)</label>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.1}
                value={d.scale}
                onChange={(e) => props.onChangeDecorationScale(d.id, Number(e.target.value))}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label className="field-label">สีตกแต่ง / แสง ({d.color})</label>
              <div className="swatch-row">
                {COLOR_PALETTE.map((c) => (
                  <button
                    key={c.id}
                    className={`swatch-btn ${d.color === c.id ? 'active' : ''}`}
                    style={{ '--c': c.hex } as React.CSSProperties}
                    title={c.label}
                    onClick={() => props.onChangeDecorationColor(d.id, c.id)}
                  />
                ))}
              </div>
            </div>

            <button className="mini-btn danger" onClick={() => props.onDeleteEntity(selection)}>
              <Trash2 size={13} /> ลบของตกแต่งนี้
            </button>
          </>
        )}
      </aside>
    )
  }

  if (selection.table === 'lanterns') {
    const l = snapshot.lanterns.find((x) => x.id === selection.id)
    if (!l) return null
    return (
      <aside className="inspector-card glass-strong">
        <div className="inspector-head">
          <div>
            <div className="inspector-kicker">LANTERNS · #{l.id}</div>
            <h3 className="inspector-title">ตะเกียง #{l.id}</h3>
          </div>
          <button className="mini-btn" onClick={props.onClose}>
            <X size={14} />
          </button>
        </div>

        {!readOnly && (
          <>
            <div>
              <label className="field-label">สีไฟ ({l.color})</label>
              <div className="swatch-row">
                {COLOR_PALETTE.map((c) => (
                  <button
                    key={c.id}
                    className={`swatch-btn ${l.color === c.id ? 'active' : ''}`}
                    style={{ '--c': c.hex } as React.CSSProperties}
                    title={c.label}
                    onClick={() => props.onUpdateLantern(l.id, { color: c.id })}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="field-label">ความสว่าง ({Math.round(l.brightness * 100)}%)</label>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={l.brightness}
                onChange={(e) => props.onUpdateLantern(l.id, { brightness: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </div>

            <div className="btn-row">
              <button
                className="mini-btn"
                onClick={() => props.onUpdateLantern(l.id, { active: l.active ? 0 : 1 })}
              >
                <Lightbulb size={13} /> {l.active ? 'ปิดไฟ' : 'เปิดไฟ'}
              </button>
              <button className="mini-btn danger" onClick={() => props.onDeleteEntity(selection)}>
                <Trash2 size={13} /> ลบตะเกียง
              </button>
            </div>
          </>
        )}
      </aside>
    )
  }

  if (selection.table === 'islands') {
    const isl = snapshot.islands.find((x) => x.id === selection.id)
    if (!isl) return null
    return (
      <aside className="inspector-card glass-strong">
        <div className="inspector-head">
          <div>
            <div className="inspector-kicker">ISLANDS · #{isl.id}</div>
            <h3 className="inspector-title">{isl.name}</h3>
          </div>
          <button className="mini-btn" onClick={props.onClose}>
            <X size={14} />
          </button>
        </div>

        {!readOnly && (
          <>
            <div>
              <label className="field-label">ชื่อเกาะ</label>
              <input
                className="text-input"
                defaultValue={isl.name}
                key={`iname-${isl.id}-${isl.name}`}
                onBlur={(e) => {
                  const v = e.target.value.trim()
                  if (v && v !== isl.name) props.onUpdateIsland(isl.id, { name: v })
                }}
              />
            </div>

            <div>
              <label className="field-label">ความสูงเหนือเมฆ ({isl.altitude} m)</label>
              <input
                type="range"
                min={1150}
                max={1260}
                step={2}
                value={isl.altitude}
                onChange={(e) => props.onUpdateIsland(isl.id, { altitude: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label className="field-label">ขนาดรัศมีเกาะ ({isl.radius.toFixed(1)})</label>
              <input
                type="range"
                min={3.0}
                max={11.0}
                step={0.4}
                value={isl.radius}
                onChange={(e) => props.onUpdateIsland(isl.id, { radius: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </div>

            {snapshot.islands.length > 1 && (
              <button className="mini-btn danger" onClick={() => props.onDeleteEntity(selection)}>
                <Trash2 size={13} /> ลบเกาะนี้ (CASCADE อาคารบนเกาะ)
              </button>
            )}
          </>
        )}
      </aside>
    )
  }

  return null
}
