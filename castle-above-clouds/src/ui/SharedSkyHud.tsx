import { Compass, Crown, Eye, Flame, Mountain, Sparkles, Swords, X } from 'lucide-react'
import { useState } from 'react'
import { WEATHER_PRESETS } from '../engine/weather'
import type { SkyNode } from '../sql/types'

interface SharedSkyHudProps {
  nodes: SkyNode[]
  selectedNode: SkyNode | null
  myUsername?: string | null
  onSelectNode: (node: SkyNode | null) => void
  onFocusNode: (worldId: string) => void
  onFocusCrownRing: () => void
  onFocusAllSky: () => void
  onVisitWorld: (slug: string) => void
  onEnterDuel: () => void
  onReturnBuild: () => void
}

export function SharedSkyHud({
  nodes,
  selectedNode,
  myUsername,
  onSelectNode,
  onFocusNode,
  onFocusCrownRing,
  onFocusAllSky,
  onVisitWorld,
  onEnterDuel,
  onReturnBuild,
}: SharedSkyHudProps) {
  const [listOpen, setListOpen] = useState(true)
  const myNode = myUsername ? nodes.find((n) => n.world.owner_username === myUsername) : null

  return (
    <>
      {/* Left Crown Sky Top 10 Drawer */}
      <aside className={`sky-rank-drawer glass ${listOpen ? '' : 'collapsed'}`}>
        <div className="sky-rank-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Crown size={15} color="#ffd85c" />
            <div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.18em', color: 'var(--warm)' }}>
                SHARED SKY · {nodes.length} CASTLES
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-soft)' }}>ความสูงเกาะ = อันดับ Elo จริง</div>
            </div>
          </div>
          <button className="mini-btn" onClick={() => setListOpen((v) => !v)}>
            {listOpen ? 'ซ่อน' : 'อันดับ'}
          </button>
        </div>

        {listOpen && (
          <div className="sky-rank-list">
            {nodes.slice(0, 12).map((n) => {
              const active = selectedNode?.world.id === n.world.id
              return (
                <button
                  key={n.world.id}
                  className={`sky-rank-row ${active ? 'active' : ''}`}
                  onClick={() => {
                    onSelectNode(n)
                    onFocusNode(n.world.id)
                  }}
                >
                  <span className={`rank-num ${n.rank <= 3 ? `top-${n.rank}` : ''}`}>
                    {n.rank <= 3 ? `👑${n.rank}` : `#${n.rank}`}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div style={{ fontSize: 12.5, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {n.world.title}
                    </div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--muted)' }}>
                      @{n.world.owner_username} · {n.elo} Elo
                    </div>
                  </span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: n.tier === 'crown' ? 'var(--warm)' : 'var(--cyan)' }}>
                    {n.skyAltitude}m
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </aside>

      {/* Selected Floating Island Info Card */}
      {selectedNode && (
        <aside className="inspector-card glass-strong" style={{ top: 82 }}>
          <div className="inspector-head">
            <div>
              <div className="inspector-kicker">
                {selectedNode.tier === 'crown' ? `👑 CROWN SKY · RANK #${selectedNode.rank}` : `SKY RANK #${selectedNode.rank}`}
              </div>
              <h3 className="inspector-title">{selectedNode.world.title}</h3>
            </div>
            <button className="mini-btn" onClick={() => onSelectNode(null)}>
              <X size={14} />
            </button>
          </div>

          <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-soft)' }}>
            by @{selectedNode.world.owner_username}
          </div>

          <div className="btn-row">
            <span className="mode-badge" style={{ color: 'var(--warm)', borderColor: 'rgba(242,194,123,0.45)' }}>
              {selectedNode.skyAltitude} m
            </span>
            <span className="mode-badge" style={{ color: 'var(--cyan)', borderColor: 'rgba(123,232,255,0.45)' }}>
              {selectedNode.elo} Elo
            </span>
            <span className="mode-badge">
              {(WEATHER_PRESETS[selectedNode.world.weather] ?? WEATHER_PRESETS.moonlit).thaiLabel}
            </span>
          </div>

          <div style={{ fontSize: 12, color: 'var(--ink-soft)' }}>
            อาคาร {selectedNode.world.stats?.buildings ?? 0} · ของแต่ง {selectedNode.world.stats?.decorations ?? 0} ·{' '}
            {selectedNode.world.visit_count} visits
          </div>

          <button
            className="pill-btn primary"
            style={{ justifyContent: 'center' }}
            onClick={() => onVisitWorld(selectedNode.world.slug)}
          >
            <Compass size={14} /> บินเข้าเยี่ยมชมเกาะนี้ & ปล่อยโคม →
          </button>
        </aside>
      )}

      {/* Bottom Shared Sky Navigation Bar */}
      <div className="visitor-bar glass-strong">
        <button className="mini-btn" onClick={onFocusCrownRing}>
          <Crown size={14} color="#ffd85c" /> ซูม Crown Ring (Top 10)
        </button>
        <button className="mini-btn" onClick={onFocusAllSky}>
          <Eye size={14} /> มุมกว้างทั้งทะเลเมฆ
        </button>
        {myNode && (
          <button
            className="mini-btn"
            onClick={() => {
              onSelectNode(myNode)
              onFocusNode(myNode.world.id)
            }}
          >
            <Mountain size={14} /> หาเกาะของฉัน (#{myNode.rank})
          </button>
        )}
        <button className="pill-btn primary" onClick={onEnterDuel}>
          <Swords size={14} /> เข้าสนามโหวต 1v1 (+15 ✨)
        </button>
        <button className="pill-btn" onClick={onReturnBuild}>
          <Sparkles size={14} /> กลับไปสร้างเกาะ
        </button>
      </div>
    </>
  )
}

/** Small floating pill shown inside /build when user clicks a distant Crown Sky Champion on the horizon */
export function CrownHorizonPopup({
  node,
  onClose,
  onVisit,
  onOpenSharedSky,
}: {
  node: SkyNode | null
  onClose: () => void
  onVisit: (slug: string) => void
  onOpenSharedSky: () => void
}) {
  if (!node) return null
  return (
    <aside className="inspector-card glass-strong" style={{ top: 118 }}>
      <div className="inspector-head">
        <div>
          <div className="inspector-kicker">👑 CROWN SKY HORIZON · #{node.rank}</div>
          <h3 className="inspector-title">{node.world.title}</h3>
        </div>
        <button className="mini-btn" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--ink-soft)', lineHeight: 1.55 }}>
        เกาะแชมป์อันดับ #{node.rank} ของ <strong>@{node.world.owner_username}</strong> ลอยอยู่ที่ความสูง{' '}
        <strong style={{ color: 'var(--warm)' }}>{node.skyAltitude} m</strong> ({node.elo} Elo)
      </div>
      <div className="btn-row">
        <button className="pill-btn primary" onClick={() => onVisit(node.world.slug)}>
          <Flame size={13} /> บินขึ้นไปเยี่ยมชม
        </button>
        <button className="mini-btn" onClick={onOpenSharedSky}>
          ดูทะเลเมฆรวม (/sky)
        </button>
      </div>
    </aside>
  )
}
