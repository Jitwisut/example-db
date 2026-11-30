import { ArrowRight, CheckCircle2, Crown, Eye, SkipForward, Sparkles, Swords } from 'lucide-react'
import { useEffect } from 'react'
import { ECONOMY } from '../domain/cosmetics'
import type { DuelMatchup, DuelVoteResult } from '../sql/types'

interface CloudDuelOverlayProps {
  matchup: DuelMatchup | null
  loading: boolean
  activeSide: 'A' | 'B' | 'both'
  voting: boolean
  result: DuelVoteResult | null
  signedIn: boolean
  onFocusSide: (side: 'A' | 'B' | 'both') => void
  onVote: (winnerSide: 'A' | 'B') => void
  onNext: () => void
  onExit: () => void
  onOpenShop: () => void
}

export function CloudDuelOverlay({
  matchup,
  loading,
  activeSide,
  voting,
  result,
  signedIn,
  onFocusSide,
  onVote,
  onNext,
  onExit,
  onOpenShop,
}: CloudDuelOverlayProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === '1') onFocusSide('A')
      else if (e.key === '2') onFocusSide('B')
      else if (e.key === '3') onFocusSide('both')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onFocusSide])

  return (
    <>
      {/* Top Challenge Theme + Camera Switcher */}
      <div className="duel-top-banner glass-strong">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.2em', color: 'var(--warm)' }}>
              ⚔️ BLIND 1V1 CLOUD DUEL · ANONYMOUS VOTING
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 500, marginTop: 2 }}>
              {matchup ? matchup.challenge.thai_title : 'กำลังสุ่มคู่ดวลบนทะเลเมฆ...'}
            </div>
            {matchup && (
              <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', marginTop: 2 }}>
                โจทย์: {matchup.challenge.theme_prompt}
              </div>
            )}
          </div>

          <div className="btn-row">
            <button
              className={`dock-tab ${activeSide === 'A' ? 'active' : ''}`}
              onClick={() => onFocusSide('A')}
            >
              [1] ดูเกาะ A
            </button>
            <button
              className={`dock-tab ${activeSide === 'B' ? 'active' : ''}`}
              onClick={() => onFocusSide('B')}
            >
              [2] ดูเกาะ B
            </button>
            <button
              className={`dock-tab ${activeSide === 'both' ? 'active' : ''}`}
              onClick={() => onFocusSide('both')}
            >
              <Eye size={13} /> [3] เทียบคู่
            </button>
            <button className="mini-btn" onClick={onExit}>
              ออก
            </button>
          </div>
        </div>
      </div>

      {/* Post-Vote Reveal Overlay Card */}
      {result && (
        <div className="duel-reveal-card glass-strong">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ok)', fontWeight: 500 }}>
            <CheckCircle2 size={18} />
            <span>บันทึกคะแนน Elo แล้ว! เกาะผู้ชนะลอยสูงขึ้นสู่ {result.winnerAltitudeAfter} m</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div
              style={{
                padding: 10,
                borderRadius: 10,
                border: '1px solid rgba(242, 194, 123, 0.55)',
                background: 'rgba(242, 194, 123, 0.08)',
              }}
            >
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--warm)' }}>👑 WINNER</div>
              <div style={{ fontFamily: 'var(--serif)', fontSize: 17, fontWeight: 500 }}>{result.winnerTitle}</div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-soft)' }}>
                @{result.winnerUsername}
              </div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--ok)', marginTop: 4 }}>
                {result.winnerEloBefore} → {result.winnerEloAfter} Elo (+{result.winnerEloAfter - result.winnerEloBefore})
              </div>
            </div>

            <div
              style={{
                padding: 10,
                borderRadius: 10,
                border: '1px solid var(--line)',
                background: 'rgba(255,255,255,0.03)',
              }}
            >
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--muted)' }}>CHALLENGER</div>
              <div style={{ fontFamily: 'var(--serif)', fontSize: 17, fontWeight: 500 }}>{result.loserTitle}</div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-soft)' }}>
                @{result.loserUsername}
              </div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
                {result.loserEloBefore} → {result.loserEloAfter} Elo
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: 12.5, color: 'var(--warm-2)' }}>
              {result.stardustAwarded > 0 ? (
                <>
                  ✨ ได้รับ <strong>+{result.stardustAwarded} Stardust</strong> (วันนี้ {result.dailyStardustEarned}/
                  {ECONOMY.dailyVoteCap} · คงเหลือ {result.newStardustBalance} ✨)
                </>
              ) : signedIn ? (
                <>ครบโควตา Stardust จากการโหวตวันนี้แล้ว ({ECONOMY.dailyVoteCap}/{ECONOMY.dailyVoteCap} ✨)</>
              ) : (
                <>ล็อกอินเพื่อสะสม +{ECONOMY.rewardVote} Stardust ทุกครั้งที่ช่วยโหวต!</>
              )}
            </div>

            <div className="btn-row">
              <button className="mini-btn" onClick={onOpenShop}>
                <Sparkles size={13} /> ร้าน Stardust
              </button>
              <button className="pill-btn primary" onClick={onNext}>
                ดวลคู่ถัดไป <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Voting Controls */}
      {!result && (
        <div className="visitor-bar glass-strong" style={{ justifyContent: 'center' }}>
          {loading || !matchup ? (
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>
              {loading ? 'กำลังเตรียมเกาะคู่ดวลในทะเลเมฆ...' : 'ยังไม่มีเกาะเข้าประกวดเพียงพอ (ต้องมีอย่างน้อย 2 เกาะ)'}
            </span>
          ) : (
            <>
              <button
                className="pill-btn primary"
                disabled={voting}
                onClick={() => onVote('A')}
                style={{ padding: '10px 18px' }}
              >
                <Crown size={15} /> โหวตเกาะ A ชนะ
              </button>

              <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)' }}>
                <Swords size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                {signedIn ? `+${ECONOMY.rewardVote} ✨ Stardust / โหวต` : 'โหวตฟรี · ล็อกอินรับ Stardust'}
              </span>

              <button
                className="pill-btn primary"
                disabled={voting}
                onClick={() => onVote('B')}
                style={{ padding: '10px 18px' }}
              >
                <Crown size={15} /> โหวตเกาะ B ชนะ
              </button>

              <button className="mini-btn" disabled={voting} onClick={onNext}>
                <SkipForward size={13} /> ข้ามคู่นี้
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
