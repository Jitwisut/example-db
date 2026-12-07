import { Camera, Check, Code, Compass, Copy, Download, Flame, Gem, Gift, Globe, Lock, LogIn, LogOut, Sparkles, TriangleAlert, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PAID_LANTERN_TIERS } from '../domain/wallet'
import { COLOR_PALETTE } from '../engine/colors'
import { WEATHER_PRESETS } from '../engine/weather'
import { templateDescription, templateName, weatherName } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import { type AuthSession, sanitizeSlug } from '../services/repository'
import { TEMPLATES } from '../sql/templates'
import type { GiftIslandMeta, GuestLanternTier, PublishedWorld, TemplateId } from '../sql/types'
import { DeleteAccountSection } from './LegalModals'
import { ConfirmButton, ErrorNote, Field, Modal, Swatches } from './kit'

function toSafeCssThumbUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed
  }
  if (/^https:\/\/[^\s"'<>()]+$/i.test(trimmed)) {
    return trimmed
  }
  return null
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard?.writeText(text)
    return true
  } catch {
    return false
  }
}

/* ==================== Sign in · Save & share ==================== */

interface AuthShareModalProps {
  repoMode: 'supabase' | 'local'
  session: AuthSession | null
  currentTitle: string
  currentWorld: PublishedWorld | null
  /** Only the builder can publish; elsewhere this dialog is the account screen */
  canPublish: boolean
  onClose: () => void
  onGoogleLogin: () => Promise<void>
  onEmailLogin: (email: string, password: string) => Promise<void>
  onEmailSignUp: (email: string, password: string, username: string, displayName: string) => Promise<void>
  onSignOut: () => Promise<void>
  onPublish: (opts: { title: string; slug: string; isPublic: boolean; giftMeta?: GiftIslandMeta | null }) => Promise<PublishedWorld>
  onOpenVisit: (slug: string) => void
  onDeleteAccountData?: () => Promise<void>
  onOpenLegal?: () => void
}

export function AuthShareModal(props: AuthShareModalProps) {
  const { session, currentTitle, currentWorld, repoMode } = props
  const { t, lang } = usePrefs()
  const isTh = lang === 'th'
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')

  const [title, setTitle] = useState(currentTitle)
  const [slug, setSlug] = useState(currentWorld?.slug || sanitizeSlug(currentTitle) || 'my-sky-castle')
  const [isPublic, setIsPublic] = useState(currentWorld?.is_public ?? true)
  const [isGiftMode, setIsGiftMode] = useState(Boolean(currentWorld?.gift_meta?.recipientName))
  const [giftRecipient, setGiftRecipient] = useState(currentWorld?.gift_meta?.recipientName ?? '')
  const [giftOccasion, setGiftOccasion] = useState<GiftIslandMeta['occasion']>(currentWorld?.gift_meta?.occasion ?? 'birthday')
  const [giftNote, setGiftNote] = useState(currentWorld?.gift_meta?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [published, setPublished] = useState<PublishedWorld | null>(currentWorld)
  const [copied, setCopied] = useState(false)
  const [embedCopied, setEmbedCopied] = useState(false)

  const shareUrl = published ? new URL(
    repoMode === 'supabase' && import.meta.env.PROD
      ? '/api/share?slug=' + encodeURIComponent(published.slug)
      : '/visit/' + encodeURIComponent(published.slug),
    window.location.origin,
  ).href : ''
  const embedSnippet = published
    ? `<iframe src="${window.location.origin}/embed/${published.slug}" width="640" height="420" style="border:0;border-radius:14px" loading="lazy"></iframe>`
    : ''
  const profileUrl = session ? `${window.location.origin}/@${session.profile.username}` : ''

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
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
    <Modal
      title={session ? (props.canPublish ? t('auth.titleIn') : `@${session.profile.username}`) : t('auth.titleOut')}
      eyebrow={props.canPublish ? t('auth.eyebrow') : undefined}
      onClose={props.onClose}
    >
      {!session ? (
        <>
          <p className="modal__lead">{t('auth.intro')}</p>
          <button
            type="button"
            className="btn btn--primary btn--lg btn--block"
            disabled={busy}
            onClick={() => run(props.onGoogleLogin)}
          >
            <LogIn size={17} aria-hidden="true" />
            {repoMode === 'local' ? t('auth.quick') : t('auth.google')}
          </button>

          <div className="row" style={{ gap: 'var(--sp-3)' }} aria-hidden="true">
            <hr className="divider grow" />
            <span className="field__hint">{t('auth.orEmail')}</span>
            <hr className="divider grow" />
          </div>

          <div className="seg seg--block" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'signin'}
              className="seg__item"
              onClick={() => setAuthTab('signin')}
            >
              {t('auth.tabSignIn')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'signup'}
              className="seg__item"
              onClick={() => setAuthTab('signup')}
            >
              {t('auth.tabSignUp')}
            </button>
          </div>

          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (busy) return
              const cleanEmail = email.trim()
              if (authTab === 'signin') void run(() => props.onEmailLogin(cleanEmail, password))
              else void run(() => props.onEmailSignUp(cleanEmail, password, username.trim(), displayName.trim()))
            }}
          >
            {authTab === 'signup' ? (
              <div className="grid-2">
                <Field label={t('auth.username')} hint={t('auth.usernameHint')}>
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                    />
                  )}
                </Field>
                <Field label={t('auth.displayName')}>
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      autoComplete="nickname"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  )}
                </Field>
              </div>
            ) : null}
            <Field label={t('auth.email')}>
              {(id) => (
                <input
                  id={id}
                  className="input"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              )}
            </Field>
            <Field label={t('auth.password')}>
              {(id) => (
                <input
                  id={id}
                  className="input"
                  type="password"
                  autoComplete={authTab === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              )}
            </Field>
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <button type="submit" className="btn btn--block" disabled={busy}>
              {authTab === 'signin' ? t('auth.submitIn') : t('auth.submitUp')}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="box row-between">
            <div>
              <div style={{ fontWeight: 600 }}>{session.profile.display_name}</div>
              <div className="field__hint">@{session.profile.username}</div>
            </div>
            <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => void run(props.onSignOut)}>
              <LogOut size={15} aria-hidden="true" /> {t('auth.signOut')}
            </button>
          </div>

          {props.canPublish ? (
            <>
              <Field label={t('share.title')}>
                {(id) => (
                  <input id={id} className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
                )}
              </Field>
              <Field label={t('share.slug')} hint={`/visit/${sanitizeSlug(slug) || '…'}`}>
                {(id) => (
                  <input
                    id={id}
                    className="input input--code"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="my-sky-castle"
                  />
                )}
              </Field>

              <div className="field">
                <span className="field__label">{t('share.visibility')}</span>
                <div className="grid-2">
                  <button type="button" className="option" aria-pressed={isPublic} onClick={() => setIsPublic(true)}>
                    <Globe size={18} aria-hidden="true" />
                    <span>
                      <span className="option__title">{t('share.public')}</span>
                      <br />
                      <span className="option__text">{t('share.publicHint')}</span>
                    </span>
                  </button>
                  <button type="button" className="option" aria-pressed={!isPublic} onClick={() => setIsPublic(false)}>
                    <Lock size={18} aria-hidden="true" />
                    <span>
                      <span className="option__title">{t('share.private')}</span>
                      <br />
                      <span className="option__text">{t('share.privateHint')}</span>
                    </span>
                  </button>
                </div>
              </div>

              <div className="box stack-sm">
                <label className="row-between" style={{ cursor: 'pointer' }}>
                  <span className="row" style={{ gap: '0.4rem', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
                    <Gift size={15} aria-hidden="true" />{' '}
                    {isTh ? 'โหมดเกาะของขวัญ / การ์ดอวยพร 3D' : '3D Gift / Greeting Card Mode'}
                  </span>
                  <input type="checkbox" checked={isGiftMode} onChange={(e) => setIsGiftMode(e.target.checked)} />
                </label>
                {isGiftMode ? (
                  <div className="stack-sm">
                    <div className="grid-2">
                      <Field label={isTh ? 'ชื่อผู้รับของขวัญ' : 'Recipient name'}>
                        {(id) => (
                          <input
                            id={id}
                            className="input"
                            maxLength={40}
                            value={giftRecipient}
                            onChange={(e) => setGiftRecipient(e.target.value)}
                            placeholder={isTh ? 'เช่น พลอย' : 'e.g. Alex'}
                          />
                        )}
                      </Field>
                      <Field label={isTh ? 'โอกาสพิเศษ' : 'Occasion'}>
                        {(id) => (
                          <select
                            id={id}
                            className="select"
                            value={giftOccasion}
                            onChange={(e) => setGiftOccasion(e.target.value as GiftIslandMeta['occasion'])}
                          >
                            <option value="birthday">{isTh ? 'วันเกิด' : 'Birthday'}</option>
                            <option value="anniversary">{isTh ? 'วันครบรอบ' : 'Anniversary'}</option>
                            <option value="celebration">{isTh ? 'ฉลองความสำเร็จ' : 'Celebration'}</option>
                            <option value="thankyou">{isTh ? 'ขอบคุณ' : 'Thank you'}</option>
                            <option value="custom">{isTh ? 'อื่น ๆ' : 'Custom'}</option>
                          </select>
                        )}
                      </Field>
                    </div>
                    <Field label={isTh ? 'ข้อความหน้าปกการ์ด' : 'Card note'}>
                      {(id) => (
                        <input
                          id={id}
                          className="input"
                          maxLength={140}
                          value={giftNote}
                          onChange={(e) => setGiftNote(e.target.value)}
                          placeholder={isTh ? 'สุขสันต์วันเกิด! ชวนเพื่อนมาปล่อยโคมกัน' : 'Happy Birthday! Release a lantern on your island'}
                        />
                      )}
                    </Field>
                  </div>
                ) : null}
              </div>

              {error ? <ErrorNote>{error}</ErrorNote> : null}

              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                disabled={busy}
                aria-busy={busy}
                onClick={() =>
                  run(async () => {
                    const giftMeta: GiftIslandMeta | null =
                      isGiftMode && giftRecipient.trim()
                        ? { recipientName: giftRecipient.trim(), occasion: giftOccasion, note: giftNote.trim() || undefined }
                        : null
                    const res = await props.onPublish({ title, slug: sanitizeSlug(slug), isPublic, giftMeta })
                    setPublished(res)
                  })
                }
              >
                {busy ? t('common.saving') : published ? t('share.update') : t('share.save')}
              </button>

              {published ? (
                <div className="notice notice--ok" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <span className="row">
                    <Check size={16} aria-hidden="true" /> {t('share.done')}
                  </span>
                  <div className="field__row">
                    <input className="input input--code" readOnly value={shareUrl} aria-label={t('share.slug')} />
                    <button
                      type="button"
                      className="btn"
                      onClick={async () => {
                        if (await copyTextSafe(shareUrl)) {
                          setCopied(true)
                          setTimeout(() => setCopied(false), 2000)
                        }
                      }}
                    >
                      {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                      {copied ? t('common.copied') : t('common.copy')}
                    </button>
                  </div>
                  <span className="field__hint">
                    {t('share.profile')}: <span className="mono">{profileUrl}</span>
                  </span>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => {
                        props.onClose()
                        props.onOpenVisit(published.slug)
                      }}
                    >
                      <Compass size={15} aria-hidden="true" /> {t('share.openVisit')}
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={async () => {
                        if (await copyTextSafe(embedSnippet)) {
                          setEmbedCopied(true)
                          setTimeout(() => setEmbedCopied(false), 2000)
                        }
                      }}
                    >
                      <Code size={14} aria-hidden="true" />{' '}
                      {embedCopied ? t('common.copied') : isTh ? 'คัดลอกโค้ด Embed' : 'Copy Embed'}
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : error ? (
            <ErrorNote>{error}</ErrorNote>
          ) : null}

          {props.onDeleteAccountData ? <DeleteAccountSection onDelete={props.onDeleteAccountData} /> : null}
          {props.onOpenLegal ? (
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                props.onClose()
                props.onOpenLegal?.()
              }}
            >
              {isTh ? 'นโยบายความเป็นส่วนตัว (PDPA) · เงื่อนไขการใช้งาน' : 'Privacy (PDPA) · Terms · Refunds'}
            </button>
          ) : null}
        </>
      )}
    </Modal>
  )
}

/* ==================== Guest wish lantern ==================== */

export function GuestLanternModal({
  worldTitle,
  defaultName,
  gemsBalance = 0,
  signedIn = false,
  onClose,
  onOpenTopUp,
  onSubmit,
}: {
  worldTitle: string
  defaultName: string
  gemsBalance?: number
  signedIn?: boolean
  onClose: () => void
  onOpenTopUp?: () => void
  onSubmit: (input: { authorName: string; message: string; color: string; tier?: GuestLanternTier }) => Promise<void>
}) {
  const { t, lang } = usePrefs()
  const isTh = lang === 'th'
  const [authorName, setAuthorName] = useState(defaultName)
  const [message, setMessage] = useState('')
  const [color, setColor] = useState('warm')
  const [tier, setTier] = useState<GuestLanternTier>('standard')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const selectedTier = PAID_LANTERN_TIERS.find((x) => x.tier === tier) ?? PAID_LANTERN_TIERS[0]
  const needsGems = selectedTier.costGems > 0 && (!signedIn || gemsBalance < selectedTier.costGems)

  return (
    <Modal title={t('lantern.title')} onClose={onClose}>
      <p className="modal__lead">{t('lantern.intro', { title: worldTitle })}</p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          if (needsGems && onOpenTopUp) {
            onClose()
            onOpenTopUp()
            return
          }
          const cleanName = authorName.trim()
          const cleanMsg = message.trim()
          if (!cleanName || !cleanMsg) {
            setError(isTh ? 'กรุณากรอกชื่อและข้อความอวยพร' : 'Please enter your name and message.')
            return
          }
          setBusy(true)
          setError('')
          try {
            await onSubmit({ authorName: cleanName, message: cleanMsg, color, tier })
            onClose()
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="field">
          <div className="row-between">
            <span className="field__label">{isTh ? 'เลือกประเภทโคมอวยพร' : 'Lantern tier'}</span>
            {signedIn ? (
              <span className="field__hint row" style={{ gap: '0.25rem', color: '#7be8ff' }}>
                <Gem size={12} aria-hidden="true" /> {gemsBalance} Gems
              </span>
            ) : null}
          </div>
          <div className="grid-2">
            {PAID_LANTERN_TIERS.map((opt) => (
              <button
                key={opt.tier}
                type="button"
                className="option"
                aria-pressed={tier === opt.tier}
                onClick={() => setTier(opt.tier)}
              >
                <span style={{ color: opt.accentHex, fontWeight: 700 }}>
                  {opt.costGems > 0 ? <Gem size={15} aria-hidden="true" /> : <Flame size={15} aria-hidden="true" />}
                </span>
                <span>
                  <span className="option__title">{isTh ? opt.thaiLabel : opt.label}</span>
                  <br />
                  <span className="option__text">
                    {opt.costGems > 0
                      ? `${opt.costGems} Gems · +${opt.creatorStardustReward} ✨ ${isTh ? 'ให้เจ้าของเกาะ' : 'to owner'}`
                      : isTh
                        ? 'ฟรี ไม่ต้องล็อกอิน'
                        : 'Free · no sign-in'}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <Field label={t('lantern.name')} hint={t('lantern.nameHint')}>
          {(id) => (
            <input
              id={id}
              className="input"
              maxLength={32}
              placeholder={t('lantern.namePh')}
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t('lantern.message')} hint={<span className="num">{message.length}/140</span>}>
          {(id) => (
            <textarea
              id={id}
              className="textarea"
              rows={3}
              maxLength={140}
              placeholder={t('lantern.messagePh')}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          )}
        </Field>
        {tier === 'standard' ? (
          <Swatches
            label={t('lantern.color')}
            options={COLOR_PALETTE.map((c) => ({ id: c.id, hex: c.hex, name: t(`color.${c.id}` as TKey) }))}
            value={color}
            onChange={setColor}
          />
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy} aria-busy={busy}>
          {selectedTier.costGems > 0 ? <Gem size={16} aria-hidden="true" /> : <Flame size={17} aria-hidden="true" />}
          {busy
            ? t('lantern.busy')
            : needsGems
              ? isTh
                ? `เติม Gems เพื่อส่งโคมนี้ (${selectedTier.costGems} Gems)`
                : `Top up Gems (${selectedTier.costGems} Gems)`
              : selectedTier.costGems > 0
                ? isTh
                  ? `ปล่อย${selectedTier.thaiLabel} (${selectedTier.costGems} Gems)`
                  : `Release ${selectedTier.label} (${selectedTier.costGems} Gems)`
                : t('lantern.submit')}
        </button>
      </form>
    </Modal>
  )
}

/* ==================== Photo & clip ==================== */

export function CaptureModal({
  title,
  onClose,
  onCapturePostcard,
  onRecordReel,
}: {
  title: string
  onClose: () => void
  onCapturePostcard: (aspect: '9:16' | '16:9') => string
  onRecordReel: (onProgress: (ratio: number) => void) => Promise<Blob>
}) {
  const { t } = usePrefs()
  const [aspect, setAspect] = useState<'9:16' | '16:9'>('9:16')
  const [previewUrl, setPreviewUrl] = useState<string>('')
  const [recording, setRecording] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
    try {
      setPreviewUrl(onCapturePostcard(aspect))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [aspect, onCapturePostcard])

  const safeName = sanitizeSlug(title) || 'castle-above-clouds'

  return (
    <Modal title={t('cap.title')} onClose={onClose}>
      <div className="row-between">
        <div className="seg" role="group" aria-label={t('cap.title')}>
          <button type="button" className="seg__item" aria-pressed={aspect === '9:16'} onClick={() => setAspect('9:16')}>
            {t('cap.portrait')}
          </button>
          <button type="button" className="seg__item" aria-pressed={aspect === '16:9'} onClick={() => setAspect('16:9')}>
            {t('cap.landscape')}
          </button>
        </div>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => {
            setError('')
            try {
              setPreviewUrl(onCapturePostcard(aspect))
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e))
            }
          }}
        >
          <Camera size={15} aria-hidden="true" /> {t('cap.retake')}
        </button>
      </div>

      {previewUrl ? (
        <div className="box" style={{ display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.35)' }}>
          <img
            src={previewUrl}
            alt={t('cap.preview')}
            style={{ maxHeight: '18rem', maxWidth: '100%', borderRadius: 'var(--r-sm)' }}
          />
        </div>
      ) : null}

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="grid-2">
        <a
          href={previewUrl || undefined}
          download={`${safeName}-${aspect.replace(':', 'x')}.png`}
          className="btn btn--primary btn--wrap"
          aria-disabled={!previewUrl}
          onClick={(e) => {
            if (!previewUrl) e.preventDefault()
          }}
        >
          <Download size={16} aria-hidden="true" /> {t('cap.download')}
        </a>
        <button
          type="button"
          className="btn btn--wrap"
          disabled={recording}
          aria-busy={recording}
          onClick={async () => {
            setRecording(true)
            setProgress(0)
            setError('')
            try {
              const blob = await onRecordReel((r) => setProgress(r))
              const url = URL.createObjectURL(blob)
              const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
              const a = document.createElement('a')
              a.href = url
              a.download = `${safeName}-8s.${ext}`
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
          <Video size={16} aria-hidden="true" />
          {recording ? t('cap.recording', { n: Math.round(progress * 100) }) : t('cap.record')}
        </button>
      </div>
    </Modal>
  )
}

/* ==================== Explore player islands ==================== */

export function ExploreModal({
  worlds,
  loading,
  sort,
  onChangeSort,
  onClose,
  onVisitWorld,
}: {
  worlds: PublishedWorld[]
  loading: boolean
  sort: 'popular' | 'recent'
  onChangeSort: (s: 'popular' | 'recent') => void
  onClose: () => void
  onVisitWorld: (slug: string) => void
}) {
  const { t, lang } = usePrefs()
  return (
    <Modal title={t('explore.title')} wide onClose={onClose}>
      <div className="seg" role="group" aria-label={t('explore.title')} style={{ alignSelf: 'flex-start' }}>
        <button type="button" className="seg__item" aria-pressed={sort === 'popular'} onClick={() => onChangeSort('popular')}>
          {t('explore.popular')}
        </button>
        <button type="button" className="seg__item" aria-pressed={sort === 'recent'} onClick={() => onChangeSort('recent')}>
          {t('explore.recent')}
        </button>
      </div>

      {loading ? (
        <div className="empty-state" role="status">
          {t('common.loading')}
        </div>
      ) : worlds.length === 0 ? (
        <div className="empty-state">{t('explore.empty')}</div>
      ) : (
        <div className="gallery">
          {worlds.map((w) => {
            const wm = WEATHER_PRESETS[w.weather] ?? WEATHER_PRESETS.moonlit
            const safeThumb = toSafeCssThumbUrl(w.thumbnail_data_url)
            return (
              <article key={w.id} className="card">
                <div
                  className="card__thumb"
                  style={
                    safeThumb
                      ? { backgroundImage: `url("${safeThumb}")` }
                      : { backgroundColor: wm.skyMid }
                  }
                >
                  <span className="chip" style={{ background: 'rgba(9,13,25,0.85)' }}>
                    {weatherName(wm, lang)}
                  </span>
                  <span className="chip num" style={{ background: 'rgba(9,13,25,0.85)' }}>
                    {t('common.meters', { n: w.stats?.maxAltitude ?? 1200 })}
                  </span>
                </div>
                <div className="card__body">
                  <h3 className="card__title">{w.title}</h3>
                  <div className="field__hint">
                    {t('common.by', { user: w.owner_username })} · {t('common.visits', { n: w.visit_count })}
                  </div>
                  <p className="card__text">
                    {t('explore.stats', {
                      b: w.stats?.buildings ?? 0,
                      d: w.stats?.decorations ?? 0,
                      l: w.stats?.lanterns ?? 0,
                    })}
                  </p>
                  <button
                    type="button"
                    className="btn btn--primary btn--block"
                    onClick={() => {
                      onClose()
                      onVisitWorld(w.slug)
                    }}
                  >
                    <Compass size={15} aria-hidden="true" /> {t('common.visit')}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

/* ==================== Start a new world ==================== */

export function TemplateModal({ onClose, onPickTemplate }: { onClose: () => void; onPickTemplate: (id: TemplateId) => void }) {
  const { t, lang } = usePrefs()
  const [chosen, setChosen] = useState<TemplateId | null>(null)
  return (
    <Modal title={t('tpl.title')} onClose={onClose}>
      <div className="notice notice--brass">
        <TriangleAlert size={16} className="text-brass" aria-hidden="true" />
        <span>{t('tpl.warn')}</span>
      </div>
      <div className="option-list">
        {Object.values(TEMPLATES).map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            className="option"
            aria-pressed={chosen === tpl.id}
            onClick={() => setChosen(tpl.id)}
          >
            <Sparkles size={18} className="text-brass" aria-hidden="true" />
            <span>
              <span className="option__title">{templateName(tpl, lang)}</span>
              <br />
              <span className="option__text">{templateDescription(tpl, lang)}</span>
            </span>
          </button>
        ))}
      </div>
      <ConfirmButton
        className="btn btn--primary btn--lg btn--block"
        disabled={!chosen}
        confirmText={t('tpl.confirm')}
        onConfirm={() => {
          if (!chosen) return
          onPickTemplate(chosen)
          onClose()
        }}
      >
        {t('menu.newWorld')}
      </ConfirmButton>
    </Modal>
  )
}
