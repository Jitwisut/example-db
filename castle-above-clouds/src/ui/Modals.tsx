import {
  Camera,
  Check,
  Compass,
  Copy,
  Download,
  Flame,
  Globe,
  Lock,
  LogOut,
  Sparkles,
  Video,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { COLOR_PALETTE } from '../engine/colors'
import { WEATHER_PRESETS } from '../engine/weather'
import { type AuthSession, sanitizeSlug } from '../services/repository'
import { TEMPLATES } from '../sql/templates'
import type { PublishedWorld, TemplateId, WeatherPreset } from '../sql/types'

/* ==================== AUTH & PUBLISH / SHARE MODAL ==================== */

interface AuthShareModalProps {
  open: boolean
  repoMode: 'supabase' | 'local'
  session: AuthSession | null
  currentTitle: string
  currentWorld: PublishedWorld | null
  onClose: () => void
  onGoogleLogin: () => Promise<void>
  onEmailLogin: (email: string, password: string) => Promise<void>
  onEmailSignUp: (email: string, password: string, username: string, displayName: string) => Promise<void>
  onSignOut: () => Promise<void>
  onPublish: (opts: { title: string; slug: string; isPublic: boolean }) => Promise<PublishedWorld>
  onOpenVisit: (slug: string) => void
}

export function AuthShareModal(props: AuthShareModalProps) {
  const { open, session, currentTitle, currentWorld, repoMode } = props
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')

  const [title, setTitle] = useState(currentTitle)
  const [slug, setSlug] = useState(currentWorld?.slug || sanitizeSlug(currentTitle) || 'my-sky-castle')
  const [isPublic, setIsPublic] = useState(currentWorld?.is_public ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [published, setPublished] = useState<PublishedWorld | null>(currentWorld)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (open) {
      setTitle(currentTitle)
      setSlug(currentWorld?.slug || sanitizeSlug(currentTitle) || 'my-sky-castle')
      setIsPublic(currentWorld?.is_public ?? true)
      setPublished(currentWorld)
      setError('')
    }
  }, [open, currentTitle, currentWorld])

  if (!open) return null

  const shareUrl = published ? `${window.location.origin}/visit/${published.slug}` : ''
  const profileUrl = session ? `${window.location.origin}/@${session.profile.username}` : ''

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal-card glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">
              SAVE & SHARE · {repoMode === 'supabase' ? 'SUPABASE ONLINE' : 'LOCAL DEV MODE'}
            </div>
            <h2>{session ? 'บันทึกและแชร์เกาะของคุณ' : 'เข้าสู่ระบบเพื่อบันทึกและแชร์เกาะ'}</h2>
          </div>
          <button className="mini-btn" onClick={props.onClose}>
            <X size={15} />
          </button>
        </div>

        {!session ? (
          <>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-soft)', lineHeight: 1.6 }}>
              ปราสาทที่คุณกำลังสร้างจะถูกเก็บรักษาไว้ครบถ้วนและผูกกับบัญชีของคุณทันทีหลังเข้าสู่ระบบ
            </p>

            <button
              className="pill-btn primary"
              style={{ justifyContent: 'center', padding: '10px 16px' }}
              disabled={busy}
              onClick={() => run(props.onGoogleLogin)}
            >
              <Sparkles size={15} />
              {repoMode === 'local'
                ? '1-Click Quick Sign-In (Sky Architect · Local Mode)'
                : 'เข้าสู่ระบบด้วย Google'}
            </button>

            <div className="btn-row" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
              <button
                className={`dock-tab ${authTab === 'signin' ? 'active' : ''}`}
                onClick={() => setAuthTab('signin')}
              >
                เข้าสู่ระบบด้วยอีเมล
              </button>
              <button
                className={`dock-tab ${authTab === 'signup' ? 'active' : ''}`}
                onClick={() => setAuthTab('signup')}
              >
                สมัครสมาชิกใหม่
              </button>
            </div>

            <form
              style={{ display: 'flex', flexDirection: 'column', gap: 9 }}
              onSubmit={(e) => {
                e.preventDefault()
                if (authTab === 'signin') run(() => props.onEmailLogin(email, password))
                else run(() => props.onEmailSignUp(email, password, username, displayName))
              }}
            >
              {authTab === 'signup' && (
                <>
                  <div>
                    <label className="field-label">ชื่อผู้ใช้ (@username สำหรับลิงก์แชร์)</label>
                    <input
                      className="text-input"
                      placeholder="เช่น sky_builder"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="field-label">ชื่อแสดงผล (Display Name)</label>
                    <input
                      className="text-input"
                      placeholder="เช่น Nong Sky"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </div>
                </>
              )}
              <div>
                <label className="field-label">อีเมล</label>
                <input
                  className="text-input"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label">รหัสผ่าน</label>
                <input
                  className="text-input"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}
              <button className="pill-btn primary" type="submit" disabled={busy} style={{ justifyContent: 'center' }}>
                {authTab === 'signin' ? 'เข้าสู่ระบบ' : 'สร้างบัญชีและบันทึกเกาะ'}
              </button>
            </form>
          </>
        ) : (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '9px 12px',
                borderRadius: 10,
                border: '1px solid var(--line)',
                background: 'rgba(255,255,255,0.03)',
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 13.5 }}>{session.profile.display_name}</div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--warm)' }}>
                  @{session.profile.username}
                </div>
              </div>
              <button className="mini-btn" onClick={() => run(props.onSignOut)}>
                <LogOut size={13} /> ออกจากระบบ
              </button>
            </div>

            <div>
              <label className="field-label">ชื่ออาณาจักร / ปราสาท</label>
              <input className="text-input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>

            <div>
              <label className="field-label">ลิงก์เฉพาะของเกาะ (/visit/{sanitizeSlug(slug) || '...'})</label>
              <input
                className="text-input"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="my-sky-castle"
              />
            </div>

            <div className="btn-row">
              <button
                className={`mini-btn ${isPublic ? 'active' : ''}`}
                style={isPublic ? { borderColor: 'var(--ok)', color: 'var(--ok)' } : undefined}
                onClick={() => setIsPublic(true)}
              >
                <Globe size={13} /> สาธารณะ (เพื่อนบินมาดู + จุดโคมลอยได้)
              </button>
              <button
                className={`mini-btn ${!isPublic ? 'active' : ''}`}
                style={!isPublic ? { borderColor: 'var(--warm)', color: 'var(--warm)' } : undefined}
                onClick={() => setIsPublic(false)}
              >
                <Lock size={13} /> ส่วนตัว
              </button>
            </div>

            {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

            <button
              className="pill-btn primary"
              style={{ justifyContent: 'center', padding: '10px 16px' }}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const res = await props.onPublish({ title, slug: sanitizeSlug(slug), isPublic })
                  setPublished(res)
                })
              }
            >
              {busy ? 'กำลังบันทึก...' : published ? 'อัปเดตเกาะที่เผยแพร่แล้ว' : 'บันทึกและสร้างลิงก์แชร์'}
            </button>

            {published && (
              <div
                style={{
                  border: '1px solid rgba(141, 230, 190, 0.35)',
                  background: 'rgba(141, 230, 190, 0.06)',
                  borderRadius: 11,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, color: 'var(--ok)', fontWeight: 500 }}>
                  เผยแพร่สำเร็จ! ส่งลิงก์นี้ให้เพื่อนบินเข้ามาชมและปล่อยโคมลอยได้เลย:
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="text-input" readOnly value={shareUrl} style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }} />
                  <button
                    className="mini-btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(shareUrl)
                      setCopied(true)
                      setTimeout(() => setCopied(false), 2000)
                    }}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                  </button>
                </div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>
                  ลิงก์โปรไฟล์หลัก: {profileUrl}
                </div>
                <button
                  className="mini-btn"
                  onClick={() => {
                    props.onClose()
                    props.onOpenVisit(published.slug)
                  }}
                >
                  <Compass size={13} /> เปิดดูหน้า Visitor Mode ของเกาะนี้ →
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* ==================== RELEASE GUEST LANTERN MODAL ==================== */

interface GuestLanternModalProps {
  open: boolean
  worldTitle: string
  defaultName: string
  onClose: () => void
  onSubmit: (input: { authorName: string; message: string; color: string }) => Promise<void>
}

export function GuestLanternModal({ open, worldTitle, defaultName, onClose, onSubmit }: GuestLanternModalProps) {
  const [authorName, setAuthorName] = useState(defaultName)
  const [message, setMessage] = useState('')
  const [color, setColor] = useState('warm')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setAuthorName(defaultName)
      setMessage('')
      setError('')
    }
  }, [open, defaultName])

  if (!open) return null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">GUEST SKY LANTERN</div>
            <h2>ปล่อยโคมลอยอวยพรบนเกาะ</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-soft)' }}>
          โคมของคุณจะลอยวนรอบปราสาท <strong>{worldTitle}</strong> ให้เจ้าของเกาะและผู้มาเยือนคนอื่นคลิกอ่านได้
        </p>

        <form
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            try {
              await onSubmit({ authorName, message, color })
              onClose()
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <div>
            <label className="field-label">ชื่อของคุณ (ไม่ต้องสมัครสมาชิกก็ปล่อยโคมได้)</label>
            <input
              className="text-input"
              maxLength={32}
              placeholder="เช่น นะโม / Sky Traveler"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="field-label">ข้อความบนโคม ({message.length}/140)</label>
            <textarea
              className="text-input"
              rows={3}
              maxLength={140}
              placeholder="ปราสาทสวยมาก! แวะมาจุดโคมทิ้งไว้ให้นะ ✨"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="field-label">สีแสงไฟของโคมลอย</label>
            <div className="swatch-row">
              {COLOR_PALETTE.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className={`swatch-btn ${color === c.id ? 'active' : ''}`}
                  style={{ '--c': c.hex } as React.CSSProperties}
                  title={c.label}
                  onClick={() => setColor(c.id)}
                />
              ))}
            </div>
          </div>

          {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

          <button className="pill-btn primary" type="submit" disabled={busy} style={{ justifyContent: 'center' }}>
            <Flame size={14} /> {busy ? 'กำลังจุดโคม...' : 'ปล่อยโคมลอยขึ้นฟ้า!'}
          </button>
        </form>
      </div>
    </div>
  )
}

/* ==================== POSTCARD & AUTO-REEL CAPTURE MODAL ==================== */

interface CaptureModalProps {
  open: boolean
  title: string
  author: string
  weather: WeatherPreset
  altitude: number
  shareUrl?: string
  onClose: () => void
  onCapturePostcard: (aspect: '9:16' | '16:9') => string
  onRecordReel: (onProgress: (ratio: number) => void) => Promise<Blob>
}

export function CaptureModal({
  open,
  title,
  onClose,
  onCapturePostcard,
  onRecordReel,
}: CaptureModalProps) {
  const [aspect, setAspect] = useState<'9:16' | '16:9'>('9:16')
  const [previewUrl, setPreviewUrl] = useState<string>('')
  const [recording, setRecording] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    try {
      setPreviewUrl(onCapturePostcard(aspect))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [open, aspect, onCapturePostcard])

  if (!open) return null

  const safeName = sanitizeSlug(title) || 'castle-above-clouds'

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">VIRAL STUDIO · POSTCARD & AUTO-REEL</div>
            <h2>ถ่ายโปสการ์ด & อัดคลิปบินโฉบ</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="btn-row">
          <button
            className={`dock-tab ${aspect === '9:16' ? 'active' : ''}`}
            onClick={() => setAspect('9:16')}
          >
            9:16 (IG Story / TikTok)
          </button>
          <button
            className={`dock-tab ${aspect === '16:9' ? 'active' : ''}`}
            onClick={() => setAspect('16:9')}
          >
            16:9 (Wallpaper / X)
          </button>
          <button className="mini-btn" onClick={() => setPreviewUrl(onCapturePostcard(aspect))}>
            <Camera size={13} /> ถ่ายมุมกล้องใหม่
          </button>
        </div>

        {previewUrl && (
          <div style={{ display: 'flex', justifyContent: 'center', background: 'rgba(0,0,0,0.4)', borderRadius: 10, padding: 10 }}>
            <img
              src={previewUrl}
              alt="Postcard preview"
              style={{
                maxHeight: 300,
                maxWidth: '100%',
                borderRadius: 8,
                border: '1px solid var(--line)',
              }}
            />
          </div>
        )}

        {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
          <a
            href={previewUrl}
            download={`${safeName}-postcard-${aspect.replace(':', 'x')}.png`}
            className="pill-btn primary"
            style={{ textDecoration: 'none', flex: 1, justifyContent: 'center' }}
          >
            <Download size={14} /> ดาวน์โหลดโปสการ์ด PNG
          </a>

          <button
            className="pill-btn"
            disabled={recording}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={async () => {
              setRecording(true)
              setProgress(0)
              setError('')
              try {
                const blob = await onRecordReel((r) => setProgress(r))
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = `${safeName}-reel-8s.webm`
                document.body.appendChild(a)
                a.click()
                a.remove()
                setTimeout(() => URL.revokeObjectURL(url), 5000)
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              } finally {
                setRecording(false)
              }
            }}
          >
            <Video size={14} /> {recording ? `กำลังอัดคลิป... ${Math.round(progress * 100)}%` : 'อัด Auto-Reel 8 วิ (WebM)'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ==================== EXPLORE SHOWCASE GALLERY MODAL ==================== */

interface ExploreModalProps {
  open: boolean
  worlds: PublishedWorld[]
  loading: boolean
  sort: 'popular' | 'recent'
  onChangeSort: (s: 'popular' | 'recent') => void
  onClose: () => void
  onVisitWorld: (slug: string) => void
}

export function ExploreModal({
  open,
  worlds,
  loading,
  sort,
  onChangeSort,
  onClose,
  onVisitWorld,
}: ExploreModalProps) {
  if (!open) return null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">EXPLORE THE SKY · PHASE 1 SHOWCASE</div>
            <h2>เยี่ยมชมปราสาทลอยฟ้าจากผู้เล่น</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="btn-row">
          <button
            className={`dock-tab ${sort === 'popular' ? 'active' : ''}`}
            onClick={() => onChangeSort('popular')}
          >
            ยอดนิยม (Most Visited)
          </button>
          <button
            className={`dock-tab ${sort === 'recent' ? 'active' : ''}`}
            onClick={() => onChangeSort('recent')}
          >
            อัปเดตล่าสุด (Recent)
          </button>
        </div>

        {loading ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>กำลังโหลดหมู่เกาะเหนือเมฆ...</div>
        ) : worlds.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>ยังไม่มีเกาะสาธารณะ</div>
        ) : (
          <div className="gallery-grid">
            {worlds.map((w) => {
              const wm = WEATHER_PRESETS[w.weather] ?? WEATHER_PRESETS.moonlit
              return (
                <article key={w.id} className="world-card">
                  <div
                    className="world-thumb"
                    style={
                      w.thumbnail_data_url
                        ? { backgroundImage: `linear-gradient(to top, rgba(7,11,22,0.85), transparent), url(${w.thumbnail_data_url})` }
                        : {
                            background: `linear-gradient(160deg, ${wm.skyMid}, ${wm.skyHorizon})`,
                          }
                    }
                  >
                    <span className="mode-badge" style={{ borderColor: 'rgba(242,194,123,0.45)', color: 'var(--warm)' }}>
                      {wm.thaiLabel}
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink)' }}>
                      {w.stats?.maxAltitude ?? 1200} m
                    </span>
                  </div>
                  <div className="world-card-body">
                    <div style={{ fontFamily: 'var(--serif)', fontSize: 19, fontWeight: 500 }}>{w.title}</div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)' }}>
                      by @{w.owner_username} · {w.visit_count} visits
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>
                      อาคาร {w.stats?.buildings ?? 0} · ของแต่ง {w.stats?.decorations ?? 0} · ตะเกียง {w.stats?.lanterns ?? 0}
                    </div>
                    <button
                      className="pill-btn primary"
                      style={{ marginTop: 6, justifyContent: 'center' }}
                      onClick={() => {
                        onClose()
                        onVisitWorld(w.slug)
                      }}
                    >
                      <Compass size={13} /> บินเข้าไปเยี่ยมชม →
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/* ==================== TEMPLATE PICKER MODAL ==================== */

interface TemplateModalProps {
  open: boolean
  onClose: () => void
  onPickTemplate: (id: TemplateId) => void
}

export function TemplateModal({ open, onClose, onPickTemplate }: TemplateModalProps) {
  if (!open) return null
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card glass-strong" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="inspector-kicker">NEW SKY WORLD</div>
            <h2>เลือกเกาะเริ่มต้นใหม่</h2>
          </div>
          <button className="mini-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {Object.values(TEMPLATES).map((tpl) => (
            <button
              key={tpl.id}
              className="dock-item"
              style={{ width: '100%', padding: 12 }}
              onClick={() => {
                onPickTemplate(tpl.id)
                onClose()
              }}
            >
              <strong style={{ fontSize: 14 }}>{tpl.thaiName}</strong>
              <span style={{ fontFamily: 'var(--thai)', fontSize: 12, color: 'var(--ink-soft)' }}>
                {tpl.description}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
