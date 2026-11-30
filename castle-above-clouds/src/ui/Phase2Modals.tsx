import {
  Award,
  Check,
  Compass,
  Crown,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { ECONOMY, STARDUST_SHOP } from '../domain/cosmetics'
import { SEASON_THEMES, eloToSkyAltitude } from '../domain/elo'
import { WEATHER_LIST } from '../engine/weather'
import type { AuthSession, CreateChallengeInput } from '../services/repository'
import type {
  Challenge,
  ChallengeEntry,
  ChallengeStatus,
  CosmeticItem,
  PublishedWorld,
  WeatherPreset,
  WorldSnapshot,
} from '../sql/types'
import { validateChallengeEntry } from '../sql/validator'

/* ==================== WEEKLY BUILD-OFF ARENA MODAL ==================== */

interface ArenaModalProps {
  open: boolean
  challenges: Challenge[]
  activeChallenge: Challenge | null
  entries: ChallengeEntry[]
  currentSnapshot: WorldSnapshot | null
  publishedWorld: PublishedWorld | null
  session: AuthSession | null
  onClose: () => void
  onSubmitCurrentWorld: (challengeId: string) => Promise<void>
  onBuildForChallenge: (challenge: Challenge) => void
  onEnterDuel: () => void
  onVisitWorld: (slug: string) => void
  onOpenAuth: () => void
}

export function ArenaModal({
  open,
  challenges,
  activeChallenge,
  entries,
  currentSnapshot,
  publishedWorld,
  session,
  onClose,
  onSubmitCurrentWorld,
  onBuildForChallenge,
  onEnterDuel,
  onVisitWorld,
  onOpenAuth,
}: ArenaModalProps) {
  const [tab, setTab] = useState<'current' | 'hall'>('current')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) setError('')
  }, [open])

  if (!open) return null

  const completed = challenges.filter((c) => c.status === 'completed')
  const budgetReport =
    activeChallenge && currentSnapshot
      ? validateChallengeEntry(currentSnapshot, activeChallenge.budget)
      : null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">WEEKLY SKY BUILD-OFF ARENA</div>
            <h2>สนามแข่งขันสร้างปราสาทประจำสัปดาห์</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
          <div className="btn-row">
            <button className={`dock-tab ${tab === 'current' ? 'active' : ''}`} onClick={() => setTab('current')}>
              <Trophy size={13} /> รอบแข่งขันปัจจุบัน
            </button>
            <button className={`dock-tab ${tab === 'hall' ? 'active' : ''}`} onClick={() => setTab('hall')}>
              <Crown size={13} /> หอเกียรติยศ ({completed.length})
            </button>
          </div>
          <button
            className="pill-btn primary"
            onClick={() => {
              onClose()
              onEnterDuel()
            }}
          >
            <Swords size={14} /> เป็นกรรมการโหวต 1v1 (+{ECONOMY.rewardVote} ✨)
          </button>
        </div>

        {tab === 'current' && activeChallenge ? (
          <>
            <div
              style={{
                border: '1px solid rgba(242, 194, 123, 0.38)',
                background: 'linear-gradient(135deg, rgba(242,194,123,0.1), rgba(123,232,255,0.06))',
                borderRadius: 12,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <strong style={{ fontFamily: 'var(--serif)', fontSize: 22 }}>{activeChallenge.thai_title}</strong>
                <span className="mode-badge">
                  {activeChallenge.status.toUpperCase()} · สิ้นสุด{' '}
                  {new Date(activeChallenge.ends_at).toLocaleDateString('th-TH')}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-soft)', lineHeight: 1.6 }}>
                {activeChallenge.theme_prompt}
              </p>

              {/* Equal Fair Budget Caps */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontFamily: 'var(--mono)', fontSize: 11 }}>
                <span className="mini-btn" style={{ cursor: 'default' }}>
                  งบเท่ากันทุกคน: เกาะ ≤ {activeChallenge.budget.maxIslands}
                </span>
                <span className="mini-btn" style={{ cursor: 'default' }}>
                  อาคาร ≤ {activeChallenge.budget.maxBuildings}
                </span>
                <span className="mini-btn" style={{ cursor: 'default' }}>
                  ของแต่ง ≤ {activeChallenge.budget.maxDecorations}
                </span>
                <span className="mini-btn" style={{ cursor: 'default' }}>
                  ตะเกียง ≤ {activeChallenge.budget.maxLanterns}
                </span>
              </div>

              {budgetReport && !budgetReport.ok && (
                <div style={{ fontSize: 12, color: 'var(--danger)' }}>
                  เกาะปัจจุบันยังส่งไม่ได้: {budgetReport.errors.join(' · ')}
                </div>
              )}
              {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

              <div className="btn-row" style={{ marginTop: 4 }}>
                <button
                  className="pill-btn primary"
                  disabled={busy}
                  onClick={async () => {
                    if (!session) {
                      onClose()
                      onOpenAuth()
                      return
                    }
                    setBusy(true)
                    setError('')
                    try {
                      await onSubmitCurrentWorld(activeChallenge.id)
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e))
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  <Sparkles size={14} />{' '}
                  {publishedWorld
                    ? `ส่ง "${publishedWorld.title}" เข้าประกวด (+${ECONOMY.rewardSubmitChallenge} ✨)`
                    : `บันทึกและส่งเกาะปัจจุบันเข้าประกวด (+${ECONOMY.rewardSubmitChallenge} ✨)`}
                </button>
                <button
                  className="mini-btn"
                  onClick={() => {
                    onClose()
                    onBuildForChallenge(activeChallenge)
                  }}
                >
                  เปิดโหมดสร้างตามงบรอบแข่งนี้ →
                </button>
              </div>
            </div>

            {/* Live Leaderboard */}
            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>
                ตารางอันดับสด ({entries.length} เกาะ · เรียงตาม Elo & ความสูงบน Shared Sky)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
                {entries.map((entry) => {
                  const alt = eloToSkyAltitude(entry.elo_rating)
                  return (
                    <div
                      key={entry.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '9px 12px',
                        borderRadius: 10,
                        border: '1px solid var(--line)',
                        background: (entry.rank ?? 99) <= 3 ? 'rgba(242, 194, 123, 0.08)' : 'rgba(255,255,255,0.025)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span
                          className={`rank-num ${(entry.rank ?? 99) <= 3 ? `top-${entry.rank}` : ''}`}
                          style={{ minWidth: 36 }}
                        >
                          {(entry.rank ?? 99) <= 3 ? `👑#${entry.rank}` : `#${entry.rank}`}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 500, fontSize: 13.5 }}>{entry.world.title}</div>
                          <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                            @{entry.world.owner_username} · W{entry.wins}/L{entry.losses} · {alt} m
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: 12.5, color: 'var(--warm)', fontWeight: 500 }}>
                          {entry.elo_rating} Elo
                        </span>
                        <button
                          className="mini-btn"
                          onClick={() => {
                            onClose()
                            onVisitWorld(entry.world.slug)
                          }}
                        >
                          <Compass size={12} /> เยี่ยมชม
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {completed.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>ยังไม่มีรอบที่ประกาศผล</div>
            ) : (
              completed.map((ch) => (
                <div
                  key={ch.id}
                  style={{
                    border: '1px solid rgba(242, 194, 123, 0.3)',
                    borderRadius: 11,
                    padding: 14,
                    background: 'rgba(255,255,255,0.03)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--warm)' }}>
                      COMPLETED SEASON
                    </div>
                    <div style={{ fontFamily: 'var(--serif)', fontSize: 19, fontWeight: 500 }}>{ch.thai_title}</div>
                    {ch.winner_title && (
                      <div style={{ fontSize: 12.5, color: 'var(--ink-soft)', marginTop: 4 }}>
                        👑 แชมป์: <strong>{ch.winner_title}</strong> โดย @{ch.winner_username}
                      </div>
                    )}
                  </div>
                  <Award size={28} color="#ffd85c" />
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ==================== STARDUST COSMETICS SHOP MODAL ==================== */

interface ShopModalProps {
  open: boolean
  session: AuthSession | null
  onClose: () => void
  onUnlock: (itemKey: string) => Promise<void>
  onEquipItem: (item: CosmeticItem) => void
  onEnterDuel: () => void
  onOpenAuth: () => void
}

export function ShopModal({
  open,
  session,
  onClose,
  onUnlock,
  onEquipItem,
  onEnterDuel,
  onOpenAuth,
}: ShopModalProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) setError('')
  }, [open])

  if (!open) return null

  const balance = session?.profile.stardust ?? 0
  const unlocked = session?.profile.unlocked_items ?? []

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">STARDUST TREASURY · RARE & LEGENDARY COSMETICS</div>
            <h2>ร้านปลดล็อกของแต่งระดับตำนาน</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '10px 14px',
            borderRadius: 11,
            border: '1px solid rgba(242, 194, 123, 0.38)',
            background: 'rgba(242, 194, 123, 0.08)',
          }}
        >
          <div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--warm)' }}>YOUR STARDUST BALANCE</div>
            <div style={{ fontFamily: 'var(--serif)', fontSize: 26, fontWeight: 500, color: 'var(--warm-2)' }}>
              ✨ {session ? balance : 'ล็อกอินเพื่อรับ 120'} Stardust
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>
              หาเพิ่มได้ฟรีจาก: โหวต 1v1 (+{ECONOMY.rewardVote} ✨) · ส่งแข่งประจำสัปดาห์ (+{ECONOMY.rewardSubmitChallenge}{' '}
              ✨) · ติด Top 3 (+{ECONOMY.rewardChampionTop1} ✨)
            </div>
          </div>

          <div className="btn-row">
            {!session && (
              <button
                className="pill-btn primary"
                onClick={() => {
                  onClose()
                  onOpenAuth()
                }}
              >
                เข้าสู่ระบบรับ 120 ✨
              </button>
            )}
            <button
              className="pill-btn"
              onClick={() => {
                onClose()
                onEnterDuel()
              }}
            >
              <Swords size={14} /> ไปโหวตหา Stardust
            </button>
          </div>
        </div>

        {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

        <div className="gallery-grid">
          {STARDUST_SHOP.map((item) => {
            const owned = unlocked.includes(item.key)
            const canAfford = balance >= item.cost
            return (
              <article
                key={item.key}
                className="world-card"
                style={{
                  borderColor: owned
                    ? 'rgba(141, 230, 190, 0.5)'
                    : item.rarity === 'legendary'
                      ? 'rgba(242, 194, 123, 0.35)'
                      : 'var(--line)',
                }}
              >
                <div
                  style={{
                    height: 76,
                    background: `radial-gradient(circle at 25% 50%, ${item.previewColor}55, rgba(10,14,28,0.96))`,
                    padding: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    className="mode-badge"
                    style={{
                      color: item.rarity === 'legendary' ? '#ffd85c' : 'var(--cyan)',
                      borderColor: item.rarity === 'legendary' ? 'rgba(255,216,92,0.5)' : 'rgba(123,232,255,0.45)',
                    }}
                  >
                    {item.rarity.toUpperCase()} · {item.category.toUpperCase()}
                  </span>
                  <i className="sw" style={{ '--c': item.previewColor, width: 16, height: 16 } as React.CSSProperties} />
                </div>

                <div className="world-card-body" style={{ flex: 1 }}>
                  <div style={{ fontFamily: 'var(--serif)', fontSize: 18, fontWeight: 500 }}>{item.thaiLabel}</div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>{item.label}</div>
                  <p style={{ margin: '4px 0 8px', fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.55, flex: 1 }}>
                    {item.description}
                  </p>

                  {owned ? (
                    <button
                      className="pill-btn"
                      style={{ justifyContent: 'center', borderColor: 'rgba(141,230,190,0.55)', color: 'var(--ok)' }}
                      onClick={() => {
                        onClose()
                        onEquipItem(item)
                      }}
                    >
                      <Check size={14} /> ปลดล็อกแล้ว · ลองใช้งานทันที →
                    </button>
                  ) : (
                    <button
                      className={`pill-btn ${canAfford && session ? 'primary' : ''}`}
                      disabled={busyKey === item.key}
                      style={{ justifyContent: 'center' }}
                      onClick={async () => {
                        if (!session) {
                          onClose()
                          onOpenAuth()
                          return
                        }
                        setBusyKey(item.key)
                        setError('')
                        try {
                          await onUnlock(item.key)
                        } catch (e) {
                          setError(e instanceof Error ? e.message : String(e))
                        } finally {
                          setBusyKey(null)
                        }
                      }}
                    >
                      {canAfford && session ? <Sparkles size={14} /> : <Lock size={13} />}
                      {busyKey === item.key ? 'กำลังปลดล็อก...' : `ปลดล็อก (${item.cost} ✨)`}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ==================== ADMIN CHALLENGE & MODERATION PANEL ==================== */

interface AdminPanelModalProps {
  open: boolean
  repoMode: 'supabase' | 'local'
  session: AuthSession | null
  challenges: Challenge[]
  worlds: PublishedWorld[]
  onClose: () => void
  onToggleDevAdmin?: () => Promise<void>
  onCreateChallenge: (input: CreateChallengeInput) => Promise<void>
  onUpdateStatus: (challengeId: string, status: ChallengeStatus) => Promise<void>
  onFinalize: (challengeId: string) => Promise<void>
  onToggleWorldPublic: (worldId: string, isPublic: boolean) => Promise<void>
}

export function AdminPanelModal({
  open,
  repoMode,
  session,
  challenges,
  worlds,
  onClose,
  onToggleDevAdmin,
  onCreateChallenge,
  onUpdateStatus,
  onFinalize,
  onToggleWorldPublic,
}: AdminPanelModalProps) {
  const [title, setTitle] = useState(SEASON_THEMES[1].title)
  const [thaiTitle, setThaiTitle] = useState(SEASON_THEMES[1].thai_title)
  const [prompt, setPrompt] = useState(SEASON_THEMES[1].theme_prompt)
  const [weather, setWeather] = useState<WeatherPreset>(SEASON_THEMES[1].recommended_weather)
  const [maxBuildings, setMaxBuildings] = useState(15)
  const [maxDecorations, setMaxDecorations] = useState(25)
  const [maxLanterns, setMaxLanterns] = useState(15)
  const [maxIslands, setMaxIslands] = useState(3)
  const [durationDays, setDurationDays] = useState(7)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!open) return null

  const isAdmin = Boolean(session?.profile.is_admin)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">ADMIN CONTROL PANEL · BUILD-OFF & MODERATION</div>
            <h2>จัดการโจทย์ประกวดประจำสัปดาห์</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {!isAdmin ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 12 }}>
            <div style={{ fontSize: 13.5, color: 'var(--ink-soft)' }}>
              หน้านี้สงวนไว้สำหรับผู้ดูแลระบบ (`profiles.is_admin = true`)
            </div>
            {repoMode === 'local' && session && onToggleDevAdmin && (
              <button className="pill-btn primary" onClick={onToggleDevAdmin} style={{ alignSelf: 'flex-start' }}>
                <Shield size={14} /> เปิดสิทธิ์ Dev Admin (Local Mode)
              </button>
            )}
          </div>
        ) : (
          <>
            {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

            {/* Quick Season Rotation Presets + Create Challenge Form */}
            <form
              style={{
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: 14,
                background: 'rgba(255,255,255,0.025)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
              onSubmit={async (e) => {
                e.preventDefault()
                setBusy(true)
                setError('')
                try {
                  await onCreateChallenge({
                    slug: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`,
                    title,
                    thai_title: thaiTitle,
                    theme_prompt: prompt,
                    recommended_weather: weather,
                    budget: { maxIslands, maxBuildings, maxDecorations, maxLanterns },
                    durationDays,
                  })
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err))
                } finally {
                  setBusy(false)
                }
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: 14 }}>สร้างโจทย์ Build-Off รอบใหม่</strong>
                <div className="btn-row">
                  {SEASON_THEMES.map((preset) => (
                    <button
                      type="button"
                      key={preset.slugPrefix}
                      className="spell-chip"
                      onClick={() => {
                        setTitle(preset.title)
                        setThaiTitle(preset.thai_title)
                        setPrompt(preset.theme_prompt)
                        setWeather(preset.recommended_weather)
                        setMaxIslands(preset.budget.maxIslands)
                        setMaxBuildings(preset.budget.maxBuildings)
                        setMaxDecorations(preset.budget.maxDecorations)
                        setMaxLanterns(preset.budget.maxLanterns)
                      }}
                    >
                      ใช้ธีม: {preset.thai_title.slice(0, 18)}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="field-label">ชื่อโจทย์ (EN)</label>
                  <input className="text-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
                </div>
                <div>
                  <label className="field-label">ชื่อโจทย์ (TH)</label>
                  <input className="text-input" value={thaiTitle} onChange={(e) => setThaiTitle(e.target.value)} required />
                </div>
              </div>

              <div>
                <label className="field-label">คำอธิบายกติกา / ธีม</label>
                <input className="text-input" value={prompt} onChange={(e) => setPrompt(e.target.value)} required />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
                <div>
                  <label className="field-label">อากาศแนะนำ</label>
                  <select
                    className="text-input"
                    value={weather}
                    onChange={(e) => setWeather(e.target.value as WeatherPreset)}
                  >
                    {WEATHER_LIST.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.thaiLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">งบเกาะ</label>
                  <input className="text-input" type="number" min={1} max={12} value={maxIslands} onChange={(e) => setMaxIslands(+e.target.value)} />
                </div>
                <div>
                  <label className="field-label">งบอาคาร</label>
                  <input className="text-input" type="number" min={3} max={60} value={maxBuildings} onChange={(e) => setMaxBuildings(+e.target.value)} />
                </div>
                <div>
                  <label className="field-label">งบของแต่ง</label>
                  <input className="text-input" type="number" min={5} max={120} value={maxDecorations} onChange={(e) => setMaxDecorations(+e.target.value)} />
                </div>
                <div>
                  <label className="field-label">งบตะเกียง</label>
                  <input className="text-input" type="number" min={3} max={80} value={maxLanterns} onChange={(e) => setMaxLanterns(+e.target.value)} />
                </div>
                <div>
                  <label className="field-label">จำนวนวัน</label>
                  <input className="text-input" type="number" min={1} max={30} value={durationDays} onChange={(e) => setDurationDays(+e.target.value)} />
                </div>
              </div>

              <button className="pill-btn primary" type="submit" disabled={busy} style={{ alignSelf: 'flex-start' }}>
                <Plus size={14} /> เปิดโจทย์แข่งขันใหม่ทันที
              </button>
            </form>

            {/* Manage Existing Challenges */}
            <div>
              <div className="field-label" style={{ marginBottom: 6 }}>
                รอบแข่งขันทั้งหมด ({challenges.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {challenges.map((ch) => (
                  <div
                    key={ch.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      padding: '9px 12px',
                      border: '1px solid var(--line)',
                      borderRadius: 10,
                    }}
                  >
                    <div>
                      <strong>{ch.thai_title}</strong>{' '}
                      <span className="mode-badge">{ch.status.toUpperCase()}</span>
                      <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                        slug: {ch.slug} · งบตึก ≤ {ch.budget.maxBuildings} · ของแต่ง ≤ {ch.budget.maxDecorations}
                      </div>
                    </div>
                    <div className="btn-row">
                      {ch.status !== 'active' && ch.status !== 'completed' && (
                        <button className="mini-btn" onClick={() => onUpdateStatus(ch.id, 'active')}>
                          เปิดรับงาน
                        </button>
                      )}
                      {ch.status === 'active' && (
                        <button className="mini-btn" onClick={() => onUpdateStatus(ch.id, 'voting')}>
                          เข้าช่วงโหวต
                        </button>
                      )}
                      {ch.status !== 'completed' && (
                        <button className="pill-btn primary" onClick={() => onFinalize(ch.id)}>
                          <Crown size={13} /> Finalize & แจกมงกุฎ Top 3
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Public World Moderation */}
            <div>
              <div className="field-label" style={{ marginBottom: 6 }}>
                ดูแลเกาะสาธารณะบนทะเลเมฆ (ล่าสุด {Math.min(8, worlds.length)} เกาะ)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 180, overflowY: 'auto' }}>
                {worlds.slice(0, 8).map((w) => (
                  <div
                    key={w.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 10px',
                      border: '1px solid var(--line)',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  >
                    <span>
                      <strong>{w.title}</strong> · @{w.owner_username} ({w.elo_rating} Elo)
                    </span>
                    <button
                      className="mini-btn"
                      onClick={() => onToggleWorldPublic(w.id, !w.is_public)}
                    >
                      {w.is_public ? <EyeOff size={12} /> : <Eye size={12} />}{' '}
                      {w.is_public ? 'ซ่อนจาก Shared Sky' : 'เปิดสาธารณะ'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
