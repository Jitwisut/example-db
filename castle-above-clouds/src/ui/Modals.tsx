import { Camera, Check, Compass, Copy, Download, Flame, Globe, Lock, LogIn, LogOut, Sparkles, TriangleAlert, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { COLOR_PALETTE } from '../engine/colors'
import { WEATHER_PRESETS } from '../engine/weather'
import { templateDescription, templateName, weatherName } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import { type AuthSession, sanitizeSlug } from '../services/repository'
import { TEMPLATES } from '../sql/templates'
import type { PublishedWorld, TemplateId } from '../sql/types'
import { ConfirmButton, ErrorNote, Field, Modal, Swatches } from './kit'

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
  onPublish: (opts: { title: string; slug: string; isPublic: boolean }) => Promise<PublishedWorld>
  onOpenVisit: (slug: string) => void
}

export function AuthShareModal(props: AuthShareModalProps) {
  const { session, currentTitle, currentWorld, repoMode } = props
  const { t } = usePrefs()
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
              if (authTab === 'signin') run(() => props.onEmailLogin(email, password))
              else run(() => props.onEmailSignUp(email, password, username, displayName))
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
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => run(props.onSignOut)}>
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

              {error ? <ErrorNote>{error}</ErrorNote> : null}

              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                disabled={busy}
                aria-busy={busy}
                onClick={() =>
                  run(async () => {
                    const res = await props.onPublish({ title, slug: sanitizeSlug(slug), isPublic })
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
                      onClick={() => {
                        navigator.clipboard?.writeText(shareUrl)
                        setCopied(true)
                        setTimeout(() => setCopied(false), 2000)
                      }}
                    >
                      {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                      {copied ? t('common.copied') : t('common.copy')}
                    </button>
                  </div>
                  <span className="field__hint">
                    {t('share.profile')}: <span className="mono">{profileUrl}</span>
                  </span>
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
                </div>
              ) : null}
            </>
          ) : error ? (
            <ErrorNote>{error}</ErrorNote>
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
  onClose,
  onSubmit,
}: {
  worldTitle: string
  defaultName: string
  onClose: () => void
  onSubmit: (input: { authorName: string; message: string; color: string }) => Promise<void>
}) {
  const { t } = usePrefs()
  const [authorName, setAuthorName] = useState(defaultName)
  const [message, setMessage] = useState('')
  const [color, setColor] = useState('warm')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return (
    <Modal title={t('lantern.title')} onClose={onClose}>
      <p className="modal__lead">{t('lantern.intro', { title: worldTitle })}</p>
      <form
        className="stack"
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
        <Swatches
          label={t('lantern.color')}
          options={COLOR_PALETTE.map((c) => ({ id: c.id, hex: c.hex, name: t(`color.${c.id}` as TKey) }))}
          value={color}
          onChange={setColor}
        />
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy} aria-busy={busy}>
          <Flame size={17} aria-hidden="true" /> {busy ? t('lantern.busy') : t('lantern.submit')}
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
        <button type="button" className="btn btn--ghost" onClick={() => setPreviewUrl(onCapturePostcard(aspect))}>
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
          href={previewUrl}
          download={`${safeName}-${aspect.replace(':', 'x')}.png`}
          className="btn btn--primary btn--wrap"
          aria-disabled={!previewUrl}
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
              const a = document.createElement('a')
              a.href = url
              a.download = `${safeName}-8s.webm`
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
            return (
              <article key={w.id} className="card">
                <div
                  className="card__thumb"
                  style={
                    w.thumbnail_data_url
                      ? { backgroundImage: `url(${w.thumbnail_data_url})` }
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
