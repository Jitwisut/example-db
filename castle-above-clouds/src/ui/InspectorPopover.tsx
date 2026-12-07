import { ExternalLink, Flame, Lightbulb, LightbulbOff, Link2, Move, RotateCw, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isItemUnlocked } from '../domain/cosmetics'
import { findCatalogItem } from '../engine/catalog'
import { COLOR_PALETTE, ROOF_PALETTE, lightColor } from '../engine/colors'
import { catalogName, dateText } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { EntitySelection, GuestLantern, WorldSnapshot } from '../sql/types'
import { ConfirmButton, Field, PanelHead, Swatches } from './kit'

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
  onAddBuildingPin?: (buildingId: number, label: string, url: string) => void
  onDeleteBuildingPin?: (pinId: number) => void
}

function isSafeHttpsUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(raw.trim())
}

export function InspectorPopover(props: InspectorPopoverProps) {
  const { selection, guestLantern, snapshot, readOnly } = props
  const { t, lang } = usePrefs()
  const [resName, setResName] = useState('')
  const [resJob, setResJob] = useState('')
  const [pinLabel, setPinLabel] = useState('')
  const [pinUrl, setPinUrl] = useState('')
  const [pinErr, setPinErr] = useState('')
  const [draftScale, setDraftScale] = useState<number | null>(null)
  const [draftBright, setDraftBright] = useState<number | null>(null)
  const [draftAlt, setDraftAlt] = useState<number | null>(null)
  const [draftRadius, setDraftRadius] = useState<number | null>(null)

  useEffect(() => {
    setResName('')
    setResJob('')
    setPinLabel('')
    setPinUrl('')
    setPinErr('')
    setDraftScale(null)
    setDraftBright(null)
    setDraftAlt(null)
    setDraftRadius(null)
  }, [selection?.table, selection?.id, guestLantern?.id])

  const lightOptions = COLOR_PALETTE.map((c) => ({ id: c.id, hex: c.hex, name: t(`color.${c.id}` as TKey) }))

  if (guestLantern) {
    const hex = lightColor(guestLantern.color).hex
    return (
      <aside className="inspector panel" aria-label={t('insp.guestLantern')}>
        <PanelHead
          eyebrow={
            <>
              <i className="sw" style={{ '--c': hex } as React.CSSProperties} aria-hidden="true" /> {t('insp.guestLantern')}
            </>
          }
          title={guestLantern.author_name}
          onClose={props.onClose}
        />
        <blockquote className="quote">“{guestLantern.message}”</blockquote>
        <div className="field__hint">{dateText(guestLantern.created_at, lang, true)}</div>
        {props.canDeleteGuestLantern ? (
          <ConfirmButton className="btn btn--danger btn--block" onConfirm={() => props.onDeleteGuestLantern(guestLantern.id)}>
            <Trash2 size={15} aria-hidden="true" /> {t('insp.removeGuest')}
          </ConfirmButton>
        ) : null}
      </aside>
    )
  }

  if (!selection || !snapshot) return null

  if (selection.table === 'buildings') {
    const b = snapshot.buildings.find((x) => x.id === selection.id)
    if (!b) return null
    const residents = snapshot.residents.filter((r) => r.building_id === b.id)
    const lanterns = snapshot.lanterns.filter((l) => l.building_id === b.id)
    const pins = (snapshot.pins ?? []).filter((p) => p.building_id === b.id)
    const cat = findCatalogItem('building', b.type)
    const roofOptions = ROOF_PALETTE.map((c) => ({
      id: c.id,
      hex: c.hex,
      name: t(`roof.${c.id}` as TKey),
      locked: !isItemUnlocked(c.lockedKey, props.unlockedItems),
    }))

    return (
      <aside className="inspector panel" aria-label={t('insp.building', { id: b.id })}>
        <PanelHead
          eyebrow={`${t('insp.building', { id: b.id })}${cat ? ` · ${catalogName(cat, lang)}` : ''}`}
          title={b.name}
          onClose={props.onClose}
        />
        {!readOnly ? (
          <>
            <Field label={t('insp.buildingName')}>
              {(id) => (
                <input
                  id={id}
                  className="input"
                  defaultValue={b.name}
                  key={`bname-${b.id}-${b.name}`}
                  maxLength={40}
                  onBlur={(e) => {
                    const v = e.target.value.trim()
                    if (!v) {
                      e.target.value = b.name
                      return
                    }
                    if (v !== b.name) props.onRenameBuilding(b.id, v)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                />
              )}
            </Field>

            <div className="grid-2">
              <button type="button" className="btn" onClick={() => props.onStartMove(selection)}>
                <Move size={15} aria-hidden="true" /> {t('insp.move')}
              </button>
              <button type="button" className="btn" onClick={() => props.onRotateEntity(selection, Math.PI / 6)}>
                <RotateCw size={15} aria-hidden="true" /> {t('insp.rotate')}
              </button>
            </div>
            <button
              type="button"
              className="btn btn--block"
              aria-pressed={Boolean(b.occupied)}
              onClick={() => props.onToggleBuildingOccupied(b.id, b.occupied ? 0 : 1)}
            >
              {b.occupied ? <LightbulbOff size={15} aria-hidden="true" /> : <Lightbulb size={15} aria-hidden="true" />}
              {b.occupied ? t('insp.windowsOff') : t('insp.windowsOn')}
            </button>

            <Swatches
              label={t('insp.roof')}
              options={roofOptions}
              value={b.roof_color}
              onChange={(c) => props.onChangeBuildingRoof(b.id, c)}
              onLocked={props.onOpenShop}
              lockedHint={t('dock.locked')}
            />

            <hr className="divider" />

            <div className="row-between">
              <span className="field__label">{t('insp.lanterns', { n: lanterns.length })}</span>
              <button type="button" className="btn btn--sm" onClick={() => props.onAddBuildingLantern(b.id, 'warm')}>
                <Flame size={14} aria-hidden="true" /> {t('insp.addLantern')}
              </button>
            </div>

            <div className="stack-sm">
              <span className="field__label">{t('insp.residents', { n: residents.length })}</span>
              <span className="field__hint">{t('insp.residentsHint')}</span>
              {residents.length > 0 ? (
                <ul className="stack-sm" style={{ margin: 0, paddingLeft: '1.1rem', fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>
                  {residents.map((r) => (
                    <li key={r.id}>
                      {r.name} <span className="muted">· {r.occupation}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <form
                className="stack-sm"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!resName.trim()) return
                  props.onAddResident(b.id, resName.trim(), resJob.trim())
                  setResName('')
                }}
              >
                <input
                  className="input"
                  placeholder={t('insp.residentName')}
                  aria-label={t('insp.residentName')}
                  value={resName}
                  maxLength={32}
                  onChange={(e) => setResName(e.target.value)}
                />
                <div className="field__row">
                  <input
                    className="input"
                    placeholder={t('insp.residentJobPh')}
                    aria-label={t('insp.residentJob')}
                    value={resJob}
                    maxLength={32}
                    onChange={(e) => setResJob(e.target.value)}
                  />
                  <button type="submit" className="btn" disabled={!resName.trim()}>
                    <UserPlus size={15} aria-hidden="true" />
                    <span className="sr-only">{t('insp.addResident')}</span>
                  </button>
                </div>
              </form>
            </div>

            <hr className="divider" />

            {props.onAddBuildingPin ? (
              <div className="stack-sm">
                <span className="field__label">
                  <Link2 size={13} aria-hidden="true" style={{ verticalAlign: '-0.12rem' }} />{' '}
                  {lang === 'th' ? `3D Link-in-Bio (${pins.length})` : `3D Link-in-Bio (${pins.length})`}
                </span>
                {pins.length > 0 ? (
                  <div className="stack-sm">
                    {pins.map((p) => (
                      <div key={p.id} className="row-between" style={{ fontSize: 'var(--fs-sm)' }}>
                        {isSafeHttpsUrl(p.url) ? (
                          <a href={p.url.trim()} target="_blank" rel="noopener noreferrer" className="row" style={{ gap: '0.3rem', color: 'var(--sky)' }}>
                            <ExternalLink size={12} aria-hidden="true" /> {p.label}
                          </a>
                        ) : (
                          <span className="muted">{p.label}</span>
                        )}
                        {props.onDeleteBuildingPin ? (
                          <button type="button" className="btn btn--sm btn--ghost" onClick={() => props.onDeleteBuildingPin?.(p.id)}>
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                <form
                  className="stack-sm"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const cleanLabel = pinLabel.trim()
                    const cleanUrl = pinUrl.trim()
                    if (!cleanLabel || !cleanUrl) return
                    if (!isSafeHttpsUrl(cleanUrl)) {
                      setPinErr(lang === 'th' ? 'กรุณาใช้ลิงก์ที่ขึ้นต้นด้วย https://' : 'Links must start with https://')
                      return
                    }
                    setPinErr('')
                    props.onAddBuildingPin?.(b.id, cleanLabel, cleanUrl)
                    setPinLabel('')
                    setPinUrl('')
                  }}
                >
                  <input
                    className="input"
                    placeholder={lang === 'th' ? 'ชื่อลิงก์ (เช่น Portfolio, GitHub)' : 'Link label (e.g. Portfolio, GitHub)'}
                    value={pinLabel}
                    maxLength={40}
                    onChange={(e) => setPinLabel(e.target.value)}
                  />
                  <div className="field__row">
                    <input
                      className="input input--code"
                      placeholder="https://..."
                      value={pinUrl}
                      maxLength={240}
                      onChange={(e) => setPinUrl(e.target.value)}
                    />
                    <button type="submit" className="btn btn--sm" disabled={!pinLabel.trim() || !pinUrl.trim()}>
                      <Link2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                  {pinErr ? <span className="field__hint" style={{ color: 'var(--danger)' }}>{pinErr}</span> : null}
                </form>
              </div>
            ) : null}

            <hr className="divider" />
            <ConfirmButton className="btn btn--danger btn--block" onConfirm={() => props.onDeleteEntity(selection)}>
              <Trash2 size={15} aria-hidden="true" /> {t('insp.demolish')}
            </ConfirmButton>
          </>
        ) : pins.length > 0 ? (
          <div className="stack-sm">
            <span className="field__label">
              <Link2 size={13} aria-hidden="true" style={{ verticalAlign: '-0.12rem' }} />{' '}
              {lang === 'th' ? 'ลิงก์ที่ปักไว้บนอาคารนี้' : 'Pinned links on this building'}
            </span>
            {pins.filter((p) => isSafeHttpsUrl(p.url)).map((p) => (
              <a
                key={p.id}
                href={p.url.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn--block"
                style={{ justifyContent: 'space-between' }}
              >
                <span>{p.label}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            ))}
          </div>
        ) : null}
      </aside>
    )
  }

  if (selection.table === 'decorations') {
    const d = snapshot.decorations.find((x) => x.id === selection.id)
    if (!d) return null
    const cat = findCatalogItem('decoration', d.kind)
    return (
      <aside className="inspector panel" aria-label={t('insp.decoration', { id: d.id })}>
        <PanelHead
          eyebrow={t('insp.decoration', { id: d.id })}
          title={cat ? catalogName(cat, lang) : d.kind.replace(/_/g, ' ')}
          onClose={props.onClose}
        />
        {!readOnly ? (
          <>
            <div className="grid-2">
              <button type="button" className="btn" onClick={() => props.onStartMove(selection)}>
                <Move size={15} aria-hidden="true" /> {t('insp.move')}
              </button>
              <button type="button" className="btn" onClick={() => props.onRotateEntity(selection, Math.PI / 6)}>
                <RotateCw size={15} aria-hidden="true" /> {t('insp.rotate')}
              </button>
            </div>
            <Field label={t('insp.size', { n: (draftScale ?? d.scale).toFixed(1) })}>
              {(id) => (
                <input
                  id={id}
                  type="range"
                  className="range"
                  min={0.5}
                  max={2.2}
                  step={0.1}
                  value={draftScale ?? d.scale}
                  onChange={(e) => setDraftScale(Number(e.target.value))}
                  onPointerUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftScale(null)
                    if (v !== d.scale) props.onChangeDecorationScale(d.id, v)
                  }}
                  onKeyUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftScale(null)
                    if (v !== d.scale) props.onChangeDecorationScale(d.id, v)
                  }}
                />
              )}
            </Field>
            <Swatches
              label={t('insp.color')}
              options={lightOptions}
              value={d.color}
              onChange={(c) => props.onChangeDecorationColor(d.id, c)}
            />
            <hr className="divider" />
            <ConfirmButton className="btn btn--danger btn--block" onConfirm={() => props.onDeleteEntity(selection)}>
              <Trash2 size={15} aria-hidden="true" /> {t('insp.removeDecoration')}
            </ConfirmButton>
          </>
        ) : null}
      </aside>
    )
  }

  if (selection.table === 'lanterns') {
    const l = snapshot.lanterns.find((x) => x.id === selection.id)
    if (!l) return null
    return (
      <aside className="inspector panel" aria-label={t('insp.lantern', { id: l.id })}>
        <PanelHead title={t('insp.lantern', { id: l.id })} onClose={props.onClose} />
        {!readOnly ? (
          <>
            <Swatches
              label={t('insp.lightColor')}
              options={lightOptions}
              value={l.color}
              onChange={(c) => props.onUpdateLantern(l.id, { color: c })}
            />
            <Field label={t('insp.brightness', { n: Math.round((draftBright ?? l.brightness) * 100) })}>
              {(id) => (
                <input
                  id={id}
                  type="range"
                  className="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={draftBright ?? l.brightness}
                  onChange={(e) => setDraftBright(Number(e.target.value))}
                  onPointerUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftBright(null)
                    if (v !== l.brightness) props.onUpdateLantern(l.id, { brightness: v })
                  }}
                  onKeyUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftBright(null)
                    if (v !== l.brightness) props.onUpdateLantern(l.id, { brightness: v })
                  }}
                />
              )}
            </Field>
            <button
              type="button"
              className="btn btn--block"
              aria-pressed={Boolean(l.active)}
              onClick={() => props.onUpdateLantern(l.id, { active: l.active ? 0 : 1 })}
            >
              {l.active ? <LightbulbOff size={15} aria-hidden="true" /> : <Lightbulb size={15} aria-hidden="true" />}
              {l.active ? t('insp.lampOff') : t('insp.lampOn')}
            </button>
            <hr className="divider" />
            <ConfirmButton className="btn btn--danger btn--block" onConfirm={() => props.onDeleteEntity(selection)}>
              <Trash2 size={15} aria-hidden="true" /> {t('insp.removeLantern')}
            </ConfirmButton>
          </>
        ) : null}
      </aside>
    )
  }

  if (selection.table === 'islands') {
    const isl = snapshot.islands.find((x) => x.id === selection.id)
    if (!isl) return null
    return (
      <aside className="inspector panel" aria-label={t('insp.island', { id: isl.id })}>
        <PanelHead eyebrow={t('insp.island', { id: isl.id })} title={isl.name} onClose={props.onClose} />
        {!readOnly ? (
          <>
            <Field label={t('insp.islandName')}>
              {(id) => (
                <input
                  id={id}
                  className="input"
                  defaultValue={isl.name}
                  key={`iname-${isl.id}-${isl.name}`}
                  maxLength={40}
                  onBlur={(e) => {
                    const v = e.target.value.trim()
                    if (!v) {
                      e.target.value = isl.name
                      return
                    }
                    if (v !== isl.name) props.onUpdateIsland(isl.id, { name: v })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                />
              )}
            </Field>
            <Field label={t('insp.altitude', { n: draftAlt ?? isl.altitude })}>
              {(id) => (
                <input
                  id={id}
                  type="range"
                  className="range"
                  min={1150}
                  max={1260}
                  step={2}
                  value={draftAlt ?? isl.altitude}
                  onChange={(e) => setDraftAlt(Number(e.target.value))}
                  onPointerUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftAlt(null)
                    if (v !== isl.altitude) props.onUpdateIsland(isl.id, { altitude: v })
                  }}
                  onKeyUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftAlt(null)
                    if (v !== isl.altitude) props.onUpdateIsland(isl.id, { altitude: v })
                  }}
                />
              )}
            </Field>
            <Field label={t('insp.radius', { n: (draftRadius ?? isl.radius).toFixed(1) })}>
              {(id) => (
                <input
                  id={id}
                  type="range"
                  className="range"
                  min={3.0}
                  max={11.0}
                  step={0.4}
                  value={draftRadius ?? isl.radius}
                  onChange={(e) => setDraftRadius(Number(e.target.value))}
                  onPointerUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftRadius(null)
                    if (v !== isl.radius) props.onUpdateIsland(isl.id, { radius: v })
                  }}
                  onKeyUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value)
                    setDraftRadius(null)
                    if (v !== isl.radius) props.onUpdateIsland(isl.id, { radius: v })
                  }}
                />
              )}
            </Field>
            {snapshot.islands.length > 1 ? (
              <>
                <hr className="divider" />
                <ConfirmButton className="btn btn--danger btn--block btn--wrap" onConfirm={() => props.onDeleteEntity(selection)}>
                  <Trash2 size={15} aria-hidden="true" /> {t('insp.removeIsland')}
                </ConfirmButton>
              </>
            ) : null}
          </>
        ) : null}
      </aside>
    )
  }

  return null
}
