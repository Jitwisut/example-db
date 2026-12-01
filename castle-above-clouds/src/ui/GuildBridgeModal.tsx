import { Check, Compass, Link2, Shield, Trash2, Users, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AuthSession } from '../services'
import type { PublishedWorld, SkyBridge, SkyBridgeType, SkyGuild, SkyNode } from '../sql/types'

interface GuildBridgeModalProps {
  open: boolean
  session: AuthSession | null
  skyNodes: SkyNode[]
  myWorlds: PublishedWorld[]
  bridges: SkyBridge[]
  guilds: SkyGuild[]
  activeGuildFilter: string | null
  initialTab?: 'bridges' | 'guilds'
  initialTargetWorldId?: string | null
  onClose: () => void
  onOpenAuth: () => void
  onRequestBridge: (fromWorldId: string, toWorldId: string, type: SkyBridgeType) => Promise<void>
  onRespondBridge: (bridgeId: string, accept: boolean) => Promise<void>
  onRemoveBridge: (bridgeId: string) => Promise<void>
  onCreateGuild: (input: { name: string; emblem: string; crestColor: string; worldId: string }) => Promise<void>
  onJoinGuild: (guildId: string, worldId: string) => Promise<void>
  onLeaveGuild: (guildId: string, worldId: string) => Promise<void>
  onFilterGuild: (guildId: string | null) => void
  onFocusWorldOnSky: (worldId: string) => void
}

const EMBLEMS = ['✦', '⚔', '👑', '🐉', '🌸', '🌙', '⚡']
const CREST_COLORS = ['#66f5c2', '#f2c27b', '#7be8ff', '#c08cff', '#ff7fb8', '#ff8c52']

const BRIDGE_LABELS: Record<SkyBridgeType, string> = {
  sky_ferry: '🛸 Sky Ferry (เรือเหาะรับส่ง)',
  lantern_chain: '🏮 Lantern Chain (สายโคมลอย + เรือเหาะ)',
  timber: '🌉 Timber Sky Bridge (สะพานไม้ลอยฟ้า)',
}

export function GuildBridgeModal({
  open,
  session,
  skyNodes,
  myWorlds,
  bridges,
  guilds,
  activeGuildFilter,
  initialTab = 'bridges',
  initialTargetWorldId,
  onClose,
  onOpenAuth,
  onRequestBridge,
  onRespondBridge,
  onRemoveBridge,
  onCreateGuild,
  onJoinGuild,
  onLeaveGuild,
  onFilterGuild,
  onFocusWorldOnSky,
}: GuildBridgeModalProps) {
  const [tab, setTab] = useState<'bridges' | 'guilds'>(initialTab)
  const [fromWorldId, setFromWorldId] = useState(myWorlds[0]?.id ?? '')
  const [toWorldId, setToWorldId] = useState(initialTargetWorldId ?? skyNodes[0]?.world.id ?? '')
  const [bridgeType, setBridgeType] = useState<SkyBridgeType>('sky_ferry')

  const [guildName, setGuildName] = useState('')
  const [guildEmblem, setGuildEmblem] = useState('✦')
  const [guildColor, setGuildColor] = useState('#7be8ff')
  const [guildWorldId, setGuildWorldId] = useState(myWorlds[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTab(initialTab)
    if (initialTargetWorldId) setToWorldId(initialTargetWorldId)
    setErr(null)
  }, [open, initialTab, initialTargetWorldId])

  if (!open) return null

  const effectiveFromId = fromWorldId || myWorlds[0]?.id || ''
  const effectiveGuildWorldId = guildWorldId || myWorlds[0]?.id || ''
  const effectiveToId =
    toWorldId && toWorldId !== effectiveFromId
      ? toWorldId
      : skyNodes.find((n) => n.world.id !== effectiveFromId)?.world.id ?? ''

  const myWorldIds = new Set(myWorlds.map((w) => w.id))

  const wrap = async (fn: () => Promise<void>) => {
    setErr(null)
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="inspector-kicker">PHASE 3 · SHARED SKY SOCIAL</div>
            <h2 className="modal-title">Sky Bridges & Sky Guilds</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="btn-row" style={{ marginBottom: 12 }}>
          <button
            className={`pill-btn ${tab === 'bridges' ? 'primary' : ''}`}
            onClick={() => setTab('bridges')}
          >
            <Link2 size={14} /> Sky Bridges ({bridges.filter((b) => b.status === 'accepted').length})
          </button>
          <button
            className={`pill-btn ${tab === 'guilds' ? 'primary' : ''}`}
            onClick={() => setTab('guilds')}
          >
            <Shield size={14} /> Sky Guilds ({guilds.length})
          </button>
          {activeGuildFilter && (
            <button className="mini-btn" onClick={() => onFilterGuild(null)}>
              แสดงเกาะทั้งหมดบน /sky
            </button>
          )}
        </div>

        {err && <div className="social-err">⚠ {err}</div>}

        {!session && (
          <div className="social-notice">
            <span>เข้าสู่ระบบและบันทึกเกาะขึ้น Shared Sky เพื่อขอเชื่อมสะพานหรือตั้งกิลด์ของคุณเอง</span>
            <button className="pill-btn primary" onClick={onOpenAuth}>
              เข้าสู่ระบบ
            </button>
          </div>
        )}

        {tab === 'bridges' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {session && myWorlds.length > 0 && (
              <div className="social-form-box">
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                  ขอเชื่อมสะพานลอยฟ้าไปยังเกาะเพื่อน
                </div>
                <div className="social-grid-3">
                  <div className="field">
                    <label>เกาะของคุณ</label>
                    <select
                      value={effectiveFromId}
                      onChange={(e) => setFromWorldId(e.target.value)}
                    >
                      {myWorlds.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>เกาะปลายทางบน /sky</label>
                    <select value={effectiveToId} onChange={(e) => setToWorldId(e.target.value)}>
                      {skyNodes
                        .filter((n) => n.world.id !== effectiveFromId)
                        .map((n) => (
                          <option key={n.world.id} value={n.world.id}>
                            #{n.rank} {n.world.title} (@{n.world.owner_username})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>รูปแบบสะพาน</label>
                    <select
                      value={bridgeType}
                      onChange={(e) => setBridgeType(e.target.value as SkyBridgeType)}
                    >
                      {(Object.keys(BRIDGE_LABELS) as SkyBridgeType[]).map((bt) => (
                        <option key={bt} value={bt}>
                          {BRIDGE_LABELS[bt]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <button
                    className="pill-btn primary"
                    disabled={busy || !effectiveFromId || !effectiveToId}
                    onClick={() =>
                      void wrap(() => onRequestBridge(effectiveFromId, effectiveToId, bridgeType))
                    }
                  >
                    <Link2 size={14} /> ส่งคำขอเชื่อมสะพาน
                  </button>
                </div>
              </div>
            )}

            <div className="social-list">
              {bridges.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: 13, padding: 12 }}>
                  ยังไม่มีสะพานเชื่อมบนท้องฟ้า
                </div>
              ) : (
                bridges.map((b) => (
                  <div key={b.id} className="social-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {b.from_title} <span style={{ color: 'var(--warm)' }}>⇄</span> {b.to_title}
                      </div>
                      <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-soft)' }}>
                        {BRIDGE_LABELS[b.bridge_type]} ·{' '}
                        <span
                          style={{
                            color:
                              b.status === 'accepted'
                                ? 'var(--ok)'
                                : b.status === 'pending'
                                  ? 'var(--warm)'
                                  : 'var(--err)',
                          }}
                        >
                          {b.status.toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <div className="btn-row">
                      <button
                        className="mini-btn"
                        onClick={() => {
                          onFocusWorldOnSky(b.from_world_id)
                          onClose()
                        }}
                      >
                        <Compass size={12} /> ซูมดู
                      </button>
                      {b.status === 'pending' && session && (
                        <>
                          <button
                            className="mini-btn active"
                            disabled={busy}
                            onClick={() => void wrap(() => onRespondBridge(b.id, true))}
                          >
                            <Check size={12} /> อนุมัติ
                          </button>
                          <button
                            className="mini-btn danger"
                            disabled={busy}
                            onClick={() => void wrap(() => onRespondBridge(b.id, false))}
                          >
                            ปฏิเสธ
                          </button>
                        </>
                      )}
                      {session && (b.requester_id === session.userId || myWorldIds.has(b.from_world_id) || myWorldIds.has(b.to_world_id)) && (
                        <button
                          className="mini-btn danger"
                          disabled={busy}
                          onClick={() => void wrap(() => onRemoveBridge(b.id))}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'guilds' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {session && myWorlds.length > 0 && (
              <div className="social-form-box">
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                  ก่อตั้ง Sky Guild ใหม่ (รวมกลุ่ม 3–5 เกาะ)
                </div>
                <div className="social-grid-3">
                  <div className="field">
                    <label>ชื่อกิลด์</label>
                    <input
                      value={guildName}
                      onChange={(e) => setGuildName(e.target.value)}
                      placeholder="เช่น Order of Starlight"
                      maxLength={40}
                    />
                  </div>
                  <div className="field">
                    <label>เกาะประจำกิลด์ของคุณ</label>
                    <select
                      value={effectiveGuildWorldId}
                      onChange={(e) => setGuildWorldId(e.target.value)}
                    >
                      {myWorlds.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>ตราสัญลักษณ์ & สีวงแหวน</label>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {EMBLEMS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          className={`mini-btn ${guildEmblem === em ? 'active' : ''}`}
                          onClick={() => setGuildEmblem(em)}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <div className="swatch-row">
                    {CREST_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`swatch ${guildColor === c ? 'active' : ''}`}
                        style={{ background: c }}
                        onClick={() => setGuildColor(c)}
                      />
                    ))}
                  </div>
                  <button
                    className="pill-btn primary"
                    disabled={busy || guildName.trim().length < 2 || !effectiveGuildWorldId}
                    onClick={() =>
                      void wrap(async () => {
                        await onCreateGuild({
                          name: guildName,
                          emblem: guildEmblem,
                          crestColor: guildColor,
                          worldId: effectiveGuildWorldId,
                        })
                        setGuildName('')
                      })
                    }
                  >
                    <Shield size={14} /> สร้างกิลด์
                  </button>
                </div>
              </div>
            )}

            <div className="social-list">
              {guilds.map((g) => {
                const myMember = g.members.find((m) => myWorldIds.has(m.world_id))
                const isFiltered = activeGuildFilter === g.id
                return (
                  <div key={g.id} className="guild-card" style={{ borderColor: `${g.crest_color}66` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <span
                          className="guild-crest"
                          style={{ background: `${g.crest_color}22`, borderColor: g.crest_color, color: g.crest_color }}
                        >
                          {g.emblem}
                        </span>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{g.name}</div>
                          <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                            <Users size={11} style={{ verticalAlign: -1 }} /> {g.members.length}/5 เกาะ
                          </div>
                        </div>
                      </div>
                      <div className="btn-row">
                        <button
                          className={`mini-btn ${isFiltered ? 'active' : ''}`}
                          onClick={() => {
                            onFilterGuild(isFiltered ? null : g.id)
                            if (g.members[0]) onFocusWorldOnSky(g.members[0].world_id)
                            onClose()
                          }}
                        >
                          {isFiltered ? 'ยกเลิกไฮไลต์' : 'โฟกัสกิลด์บน /sky'}
                        </button>
                        {session && myWorlds.length > 0 && !myMember && g.members.length < 5 && (
                          <button
                            className="pill-btn primary"
                            disabled={busy}
                            onClick={() => void wrap(() => onJoinGuild(g.id, effectiveGuildWorldId))}
                          >
                            เข้าร่วมกิลด์
                          </button>
                        )}
                        {myMember && (
                          <button
                            className="mini-btn danger"
                            disabled={busy}
                            onClick={() => void wrap(() => onLeaveGuild(g.id, myMember.world_id))}
                          >
                            ออกจากกิลด์
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="guild-members">
                      {g.members.map((m) => (
                        <button
                          key={m.world_id}
                          className="mini-btn"
                          onClick={() => {
                            onFocusWorldOnSky(m.world_id)
                            onClose()
                          }}
                        >
                          {m.role === 'leader' ? '👑 ' : ''}
                          {m.world_title} (@{m.owner_username})
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
