import {
  Bot,
  Copy,
  Crown,
  FastForward,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Timer,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react'
import { useState } from 'react'
import { BLITZ_THEMES, sanitizeRoomCode } from '../services/realtimeBlitz'
import type { BlitzPlayer, BlitzRoomState, BlitzTheme } from '../sql/types'

interface BlitzOverlayProps {
  state: BlitzRoomState
  selfId: string
  rankedPlayers: BlitzPlayer[]
  onJoinRoomCode: (code: string) => void
  onUpdateConfig: (cfg: { theme?: BlitzTheme; durationSec?: number; botsEnabled?: boolean }) => void
  onStartMatch: () => void
  onFinishBuildingNow: () => void
  onAdvanceTour: () => void
  onCastVote: (targetId: string, stars: number) => void
  onSendEmote: (icon: string) => void
  onOpenMagicWand: () => void
  onSaveCastle: () => Promise<void>
  onPlayAgain: () => void
  onLeaveBlitz: () => void
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export function BlitzOverlay({
  state,
  selfId,
  rankedPlayers,
  onJoinRoomCode,
  onUpdateConfig,
  onStartMatch,
  onFinishBuildingNow,
  onAdvanceTour,
  onCastVote,
  onSendEmote,
  onOpenMagicWand,
  onSaveCastle,
  onPlayAgain,
  onLeaveBlitz,
}: BlitzOverlayProps) {
  const [joinInput, setJoinInput] = useState('')
  const [copied, setCopied] = useState(false)
  const [savingCastle, setSavingCastle] = useState(false)
  const [savedDone, setSavedDone] = useState(false)

  const copyInvite = async () => {
    const url = `${window.location.origin}/blitz/${state.roomCode}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  // ==================== 1. LOBBY PHASE ====================
  if (state.phase === 'lobby') {
    return (
      <div className="blitz-lobby-wrap">
        <div className="modal-card modal-wide glass-strong">
          <div className="modal-head">
            <div>
              <div className="inspector-kicker">
                <Zap size={12} style={{ verticalAlign: -2 }} /> REAL-TIME MULTIPLAYER ARENA ·{' '}
                {state.transportMode === 'supabase' ? 'SUPABASE REALTIME' : 'LOCAL CROSS-TAB + BOTS'}
              </div>
              <h2 className="modal-title">10-Minute Sky Blitz</h2>
            </div>
            <button className="mini-btn" onClick={onLeaveBlitz}>
              <X size={15} /> ออกจากโหมด
            </button>
          </div>

          <div className="blitz-room-banner">
            <div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                ROOM CODE (เปิดแท็บใหม่หรือส่งให้เพื่อนเข้าห้องเดียวกันได้ทันที)
              </div>
              <div className="blitz-code">{state.roomCode}</div>
            </div>
            <div className="btn-row">
              <button className="mini-btn" onClick={() => void copyInvite()}>
                <Copy size={13} /> {copied ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์เชิญ'}
              </button>
              <form
                style={{ display: 'flex', gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault()
                  const c = sanitizeRoomCode(joinInput)
                  if (c.length >= 3) {
                    onJoinRoomCode(c)
                    setJoinInput('')
                  }
                }}
              >
                <input
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                  placeholder="ใส่รหัสห้องอื่น..."
                  style={{ width: 132 }}
                  maxLength={8}
                />
                <button className="mini-btn active" type="submit">
                  เข้าร่วม
                </button>
              </form>
            </div>
          </div>

          <div className="social-grid-3" style={{ marginTop: 12 }}>
            <div className="field">
              <label>โจทย์ประจำรอบ (Theme)</label>
              <select
                value={state.theme.id}
                onChange={(e) => {
                  const found = BLITZ_THEMES.find((t) => t.id === e.target.value)
                  if (found) onUpdateConfig({ theme: found })
                }}
              >
                {BLITZ_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.thaiTitle} ({t.title})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>ระยะเวลาแข่งขัน</label>
              <div className="btn-row">
                <button
                  type="button"
                  className={`mini-btn ${state.durationSec === 180 ? 'active' : ''}`}
                  onClick={() => onUpdateConfig({ durationSec: 180 })}
                >
                  ⚡ 3 นาที (Quick)
                </button>
                <button
                  type="button"
                  className={`mini-btn ${state.durationSec === 600 ? 'active' : ''}`}
                  onClick={() => onUpdateConfig({ durationSec: 600 })}
                >
                  🏰 10 นาที (Standard)
                </button>
              </div>
            </div>

            <div className="field">
              <label>คู่แข่ง AI Bots (เติมห้องเป็น 4 คน)</label>
              <button
                type="button"
                className={`mini-btn ${state.botsEnabled ? 'active' : ''}`}
                onClick={() => onUpdateConfig({ botsEnabled: !state.botsEnabled })}
              >
                <Bot size={13} /> {state.botsEnabled ? 'เปิด AI Bots (สร้างสดรอบเกาะ)' : 'ปิด AI Bots (เฉพาะผู้เล่นจริง)'}
              </button>
            </div>
          </div>

          <div style={{ fontSize: 12.5, color: 'var(--ink-soft)', marginTop: 8 }}>
            🎯 โจทย์: <strong style={{ color: 'var(--warm)' }}>{state.theme.prompt}</strong>
          </div>

          <div className="blitz-roster">
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)', marginBottom: 6 }}>
              <Users size={12} style={{ verticalAlign: -2 }} /> ผู้เข้าแข่งขันในห้อง ({state.players.length}/8)
            </div>
            <div className="btn-row">
              {state.players.map((p) => (
                <span key={p.id} className="mode-badge" style={{ color: p.id === selfId ? 'var(--warm)' : 'var(--ink)' }}>
                  {p.isBot ? '🤖 ' : '🏰 '}
                  {p.name}
                  {p.id === selfId ? ' (คุณ)' : ''}
                </span>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
            <button className="pill-btn primary" onClick={onStartMatch}>
              <Play size={14} /> เริ่มแข่ง Sky Blitz ทันที!
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ==================== 2. BUILDING PHASE HUD ====================
  if (state.phase === 'building') {
    const urgent = state.remainingSec <= 10
    return (
      <>
        <div className={`blitz-timer-hud glass-strong ${urgent ? 'urgent' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Timer size={16} color={urgent ? '#ff7b6b' : '#f2c27b'} />
            <span className="blitz-clock">{formatClock(state.remainingSec)}</span>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 12, fontWeight: 600 }}>{state.theme.thaiTitle}</div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--muted)' }}>
                ROOM {state.roomCode} · {state.players.length} PLAYERS
              </div>
            </div>
          </div>

          <div className="btn-row">
            <button className="mini-btn" onClick={onOpenMagicWand} title="ใช้ Magic Wand เสกไว">
              <Wand2 size={13} color="#c08cff" /> Wand
            </button>
            {['✨', '🔥', '🏰'].map((em) => (
              <button key={em} className="mini-btn" onClick={() => onSendEmote(em)} title="ส่ง Emote ให้ห้อง">
                {em}
              </button>
            ))}
            <button className="mini-btn active" onClick={onFinishBuildingNow} title="จบเวลาและเริ่มช่วงทัวร์โหวตทันที">
              <FastForward size={13} /> จบและเริ่มโหวต
            </button>
            <button className="mini-btn danger" onClick={onLeaveBlitz}>
              ออก
            </button>
          </div>
        </div>

        {/* Rival Live Progress Feed (Top Left below TopBar) */}
        <aside className="blitz-rivals-feed glass">
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--cyan)', marginBottom: 4 }}>
            LIVE RIVALS AROUND YOU
          </div>
          {state.players.map((p) => (
            <div key={p.id} className="blitz-rival-line">
              <span style={{ color: p.id === selfId ? 'var(--warm)' : 'var(--ink)' }}>
                {p.isBot ? '🤖' : '🏰'} {p.name}
                {p.lastEmote && Date.now() - p.lastEmote.ts < 4500 ? ` ${p.lastEmote.icon}` : ''}
              </span>
              <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                {p.buildingCount}B · {p.decorationCount}D
              </span>
            </div>
          ))}
        </aside>
      </>
    )
  }

  // ==================== 3. CINEMATIC TOURING & VOTING PHASE ====================
  if (state.phase === 'touring') {
    const current = state.players[state.tourIndex] ?? state.players[0]
    const isSelf = current?.id === selfId
    const myStars = current ? state.myVotes[current.id] ?? 0 : 0

    return (
      <div className="blitz-tour-bar glass-strong">
        <div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--warm)', letterSpacing: '0.16em' }}>
            CINEMATIC ISLAND TOUR · {state.tourIndex + 1}/{state.players.length} · {state.tourRemainingSec}s
          </div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {current?.isBot ? '🤖 ' : '🏰 '}
            {current?.name} {isSelf ? '(เกาะของคุณ)' : ''}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-soft)' }}>
            อาคาร {current?.buildingCount ?? 0} หลัง · ของตกแต่ง {current?.decorationCount ?? 0} ชิ้น
          </div>
        </div>

        {!isSelf && current ? (
          <div className="btn-row">
            <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>ให้คะแนน:</span>
            {[1, 2, 3].map((stars) => (
              <button
                key={stars}
                className={`pill-btn ${myStars === stars ? 'primary' : ''}`}
                onClick={() => onCastVote(current.id, stars)}
              >
                <Star size={13} fill={myStars >= stars ? 'currentColor' : 'none'} /> {stars} ดาว
              </button>
            ))}
          </div>
        ) : (
          <span className="mode-badge" style={{ color: 'var(--cyan)' }}>
            เพื่อนกำลังชมเกาะของคุณ ✨
          </span>
        )}

        <button className="mini-btn" onClick={onAdvanceTour}>
          <FastForward size={13} /> เกาะถัดไป
        </button>
      </div>
    )
  }

  // ==================== 4. RESULTS PODIUM PHASE ====================
  const winner = rankedPlayers[0]
  return (
    <div className="blitz-lobby-wrap">
      <div className="modal-card modal-wide glass-strong">
        <div className="modal-head">
          <div>
            <div className="inspector-kicker">SKY BLITZ COMPLETE · ROOM {state.roomCode}</div>
            <h2 className="modal-title">
              <Crown size={20} color="#ffd85c" style={{ verticalAlign: -3, marginRight: 6 }} />
              แชมป์รอบนี้: {winner?.name ?? '—'}
            </h2>
          </div>
          <button className="mini-btn" onClick={onLeaveBlitz}>
            <X size={15} />
          </button>
        </div>

        {state.stardustAwarded ? (
          <div className="social-notice" style={{ borderColor: 'rgba(242, 194, 123, 0.45)' }}>
            <span>
              <Sparkles size={14} color="#ffd85c" style={{ verticalAlign: -2 }} /> คุณได้รับรางวัล{' '}
              <strong style={{ color: 'var(--warm)' }}>+{state.stardustAwarded} ✨ Stardust</strong> จากการแข่งขันรอบนี้!
            </span>
          </div>
        ) : null}

        <div className="social-list" style={{ marginTop: 10 }}>
          {rankedPlayers.map((p, idx) => (
            <div key={p.id} className="social-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className={`rank-num ${idx < 3 ? `top-${idx + 1}` : ''}`}>
                  {idx === 0 ? '👑 #1' : `#${idx + 1}`}
                </span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                    {p.name} {p.id === selfId ? '(คุณ)' : ''}
                  </div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                    {p.buildingCount} อาคาร · {p.decorationCount} ของตกแต่ง
                  </div>
                </div>
              </div>
              <span style={{ fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--warm)', fontWeight: 600 }}>
                ⭐ {p.votes} คะแนน
              </span>
            </div>
          ))}
        </div>

        <div className="btn-row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button
            className="pill-btn"
            disabled={savingCastle || savedDone}
            onClick={async () => {
              setSavingCastle(true)
              try {
                await onSaveCastle()
                setSavedDone(true)
              } finally {
                setSavingCastle(false)
              }
            }}
          >
            <Save size={14} /> {savedDone ? 'บันทึกปราสาทลงคลังแล้ว ✓' : savingCastle ? 'กำลังบันทึก...' : 'เก็บปราสาทนี้ไว้แก้ไขต่อ'}
          </button>
          <button className="pill-btn primary" onClick={onPlayAgain}>
            <RotateCcw size={14} /> แข่งรอบใหม่
          </button>
          <button className="mini-btn" onClick={onLeaveBlitz}>
            กลับโหมดสร้างปกติ
          </button>
        </div>
      </div>
    </div>
  )
}
