import { Award, Check, Compass, Crown, Eye, EyeOff, Flag, Gem, Hammer, Lock, LogIn, Plus, Shield, Sparkles, Swords } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ECONOMY, STARDUST_SHOP } from '../domain/cosmetics'
import { SEASON_THEMES, eloToSkyAltitude } from '../domain/elo'
import { WEATHER_LIST } from '../engine/weather'
import { challengeTitle, cosmeticDescription, cosmeticName, dateText, weatherName } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { AuthSession, CreateChallengeInput } from '../services/repository'
import type {
  Challenge,
  ChallengeEntry,
  ChallengeStatus,
  ContentReport,
  ContentReportStatus,
  CosmeticItem,
  PublishedWorld,
  TopUpOrder,
  TopUpPackage,
  WalletLedgerEntry,
  WeatherPreset,
  WorldSnapshot,
} from '../sql/types'
import { validateChallengeEntry } from '../sql/validator'
import { TopUpTabContent, UtilityPacksTabContent, WalletHistoryTabContent } from './TopUpModal'
import { ErrorNote, Field, Modal, Rank, Stardust } from './kit'

/* ==================== Weekly contest ==================== */

interface ArenaModalProps {
  challenges: Challenge[]
  activeChallenge: Challenge | null
  entries: ChallengeEntry[]
  currentSnapshot: WorldSnapshot | null
  publishedWorld: PublishedWorld | null
  session: AuthSession | null
  repoMode?: 'supabase' | 'local'
  onClose: () => void
  onSubmitCurrentWorld: (challengeId: string) => Promise<void>
  onBuildForChallenge: (challenge: Challenge) => void
  onEnterDuel: () => void
  onVisitWorld: (slug: string) => void
  onOpenAuth: () => void
}

export function ArenaModal({
  challenges,
  activeChallenge,
  entries,
  currentSnapshot,
  publishedWorld,
  session,
  repoMode = 'local',
  onClose,
  onSubmitCurrentWorld,
  onBuildForChallenge,
  onEnterDuel,
  onVisitWorld,
  onOpenAuth,
}: ArenaModalProps) {
  const { t, lang } = usePrefs()
  const [tab, setTab] = useState<'current' | 'hall'>('current')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const completed = challenges.filter((c) => c.status === 'completed')
  const budgetReport =
    activeChallenge && currentSnapshot ? validateChallengeEntry(currentSnapshot, activeChallenge.budget) : null

  return (
    <Modal title={t('arena.title')} wide onClose={onClose}>
      <div className="row-between">
        <div className="seg" role="tablist" aria-label={t('arena.title')}>
          <button type="button" role="tab" aria-selected={tab === 'current'} className="seg__item" onClick={() => setTab('current')}>
            {t('arena.tabCurrent')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'hall'} className="seg__item" onClick={() => setTab('hall')}>
            {t('arena.tabHall', { n: completed.length })}
          </button>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => {
            onClose()
            onEnterDuel()
          }}
        >
          <Swords size={15} aria-hidden="true" /> {t('arena.judge')} <Stardust amount={`+${ECONOMY.rewardVote}`} size={13} />
        </button>
      </div>

      {tab === 'current' ? (
        activeChallenge ? (
          <>
            <section className="box stack">
              <div className="row-between">
                <h3 className="card__title" style={{ fontSize: 'var(--fs-xl)' }}>
                  {challengeTitle(activeChallenge, lang)}
                </h3>
                <div className="row">
                  <span className="chip chip--brass">{t(`arena.status.${activeChallenge.status}` as TKey)}</span>
                  <span className="chip">{t('arena.ends', { date: dateText(activeChallenge.ends_at, lang) })}</span>
                </div>
              </div>
              <p className="card__text">{activeChallenge.theme_prompt}</p>
              <div className="stack-sm">
                <span className="field__label">{t('arena.budget')}</span>
                <div className="row">
                  <span className="chip">
                    {t('dock.quota.islands')} ≤ {activeChallenge.budget.maxIslands}
                  </span>
                  <span className="chip">
                    {t('dock.quota.buildings')} ≤ {activeChallenge.budget.maxBuildings}
                  </span>
                  <span className="chip">
                    {t('dock.quota.decorations')} ≤ {activeChallenge.budget.maxDecorations}
                  </span>
                  <span className="chip">
                    {t('dock.quota.lanterns')} ≤ {activeChallenge.budget.maxLanterns}
                  </span>
                </div>
              </div>

              {activeChallenge.status !== 'active' ? (
                <div className="notice notice--brass">{t('arena.closedForEntries')}</div>
              ) : null}
              {budgetReport && !budgetReport.ok ? (
                <ErrorNote>{t('arena.cantSubmit', { why: budgetReport.errors.join(' · ') })}</ErrorNote>
              ) : null}
              {!currentSnapshot && session ? (
                <div className="notice notice--brass">
                  {lang === 'th'
                    ? 'กรุณากลับไปที่เกาะของคุณในโหมดสร้าง (/build) เพื่อส่งผลงานเข้าประกวด'
                    : 'Open your own island in Build mode (/build) to enter the contest.'}
                </div>
              ) : null}
              {error ? <ErrorNote>{error}</ErrorNote> : null}

              <div className="row">
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={
                    busy ||
                    activeChallenge.status !== 'active' ||
                    (Boolean(session) && (!currentSnapshot || (budgetReport !== null && !budgetReport.ok)))
                  }
                  aria-busy={busy}
                  onClick={async () => {
                    if (busy) return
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
                  {session ? <Sparkles size={15} aria-hidden="true" /> : <LogIn size={15} aria-hidden="true" />}
                  {session ? t('arena.submit') : t('nav.signIn')}
                  {session && repoMode === 'local' ? <span className="num">+{ECONOMY.rewardSubmitChallenge}</span> : null}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={activeChallenge.status !== 'active'}
                  onClick={() => {
                    onClose()
                    onBuildForChallenge(activeChallenge)
                  }}
                >
                  <Hammer size={15} aria-hidden="true" /> {t('arena.buildFor')}
                </button>
              </div>
              {publishedWorld ? <span className="field__hint">{publishedWorld.title}</span> : null}
            </section>

            <section className="stack-sm" aria-labelledby="arena-standings">
              <h3 id="arena-standings" className="section-label">
                {t('arena.standings', { n: entries.length })}
              </h3>
              {entries.length === 0 ? (
                <div className="empty-state">{t('arena.noEntries')}</div>
              ) : (
                <div className="list scroll-area">
                  {entries.map((entry) => (
                    <div key={entry.id} className={`list-row ${(entry.rank ?? 99) <= 3 ? 'is-active' : ''}`}>
                      <Rank n={entry.rank ?? 0} />
                      <div className="list-row__main">
                        <div className="list-row__title">{entry.world.title}</div>
                        <div className="list-row__meta">
                          @{entry.world.owner_username} · {t('arena.record', { w: entry.wins, l: entry.losses })} ·{' '}
                          {t('common.meters', { n: eloToSkyAltitude(entry.elo_rating) })}
                        </div>
                      </div>
                      <span className="text-brass">{t('common.elo', { n: entry.elo_rating })}</span>
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          onClose()
                          onVisitWorld(entry.world.slug)
                        }}
                      >
                        <Compass size={14} aria-hidden="true" /> {t('common.visit')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : (
          <div className="empty-state">{t('arena.noActive')}</div>
        )
      ) : (
        <div className="list">
          {completed.length === 0 ? (
            <div className="empty-state">{t('arena.hallEmpty')}</div>
          ) : (
            completed.map((ch) => (
              <div key={ch.id} className="list-row">
                <Award size={26} style={{ color: 'var(--rank-1)' }} aria-hidden="true" />
                <div className="list-row__main">
                  <div className="list-row__title">{challengeTitle(ch, lang)}</div>
                  {ch.winner_title ? (
                    <div className="list-row__meta">{t('arena.champion', { title: ch.winner_title, user: ch.winner_username ?? '' })}</div>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </Modal>
  )
}

/* ==================== Stardust shop ==================== */

export type ShopTab = 'cosmetics' | 'topup' | 'packs' | 'history'

export function ShopModal({
  session,
  repoMode = 'local',
  initialTab = 'cosmetics',
  topUpPackages,
  topUpLoading = false,
  onClose,
  onUnlock,
  onEquipItem,
  onEnterDuel,
  onOpenAuth,
  onCreateCheckout,
  onBuyUtilityPack,
  onLoadWalletHistory,
  onRedeemPromoCode,
  onOpenRefundPolicy,
}: {
  session: AuthSession | null
  repoMode?: 'supabase' | 'local'
  initialTab?: ShopTab
  topUpPackages?: TopUpPackage[]
  topUpLoading?: boolean
  onClose: () => void
  onUnlock: (itemKey: string) => Promise<void>
  onEquipItem: (item: CosmeticItem) => void
  onEnterDuel: () => void
  onOpenAuth: () => void
  onCreateCheckout?: (packageId: string) => Promise<TopUpOrder>
  onBuyUtilityPack?: (packKey: string) => Promise<void>
  onLoadWalletHistory?: () => Promise<{ orders: TopUpOrder[]; ledger: WalletLedgerEntry[] }>
  onRedeemPromoCode?: (code: string) => Promise<{ gemsAwarded: number; stardustAwarded: number; aiCreditsAwarded: number }>
  onOpenRefundPolicy?: () => void
}) {
  const { t, lang } = usePrefs()
  const isTh = lang === 'th'
  const [tab, setTab] = useState<ShopTab>(initialTab)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState('')

  const balance = session?.profile.stardust ?? 0
  const gemsBalance = session?.profile.gems ?? 0
  const unlocked = session?.profile.unlocked_items ?? []

  return (
    <Modal title={t('shop.title')} wide onClose={onClose}>
      <section className="box notice--brass row-between">
        <div className="stack-sm">
          <span className="field__label">{t('shop.balance')}</span>
          <div className="row" style={{ gap: '1rem', fontSize: 'var(--fs-2xl)' }}>
            {session ? (
              <>
                <Stardust amount={balance} size={22} />
                <span className="row" style={{ gap: '0.3rem', color: '#7be8ff', fontWeight: 700 }}>
                  <Gem size={20} aria-hidden="true" /> <span className="num">{gemsBalance}</span>
                </span>
              </>
            ) : (
              <span className="text-brass">{t('shop.signInBonus', { n: ECONOMY.startingStardust })}</span>
            )}
          </div>
          <span className="field__hint">
            {t('shop.earn', { a: ECONOMY.rewardVote, b: ECONOMY.rewardSubmitChallenge, c: ECONOMY.rewardChampionTop1 })}
          </span>
        </div>
        <div className="row">
          {!session ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                onClose()
                onOpenAuth()
              }}
            >
              <LogIn size={15} aria-hidden="true" /> {t('nav.signIn')}
            </button>
          ) : null}
          <button type="button" className="btn btn--primary" onClick={() => setTab('topup')}>
            <Gem size={15} aria-hidden="true" /> {isTh ? 'เติม Gems' : 'Top Up'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onClose()
              onEnterDuel()
            }}
          >
            <Swords size={15} aria-hidden="true" /> {t('shop.goVote')}
          </button>
        </div>
      </section>

      <div className="seg seg--block" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'cosmetics'} className="seg__item" onClick={() => setTab('cosmetics')}>
          {isTh ? 'ของตกแต่ง 3D' : '3D Cosmetics'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'topup'} className="seg__item" onClick={() => setTab('topup')}>
          {isTh ? 'เติม Astral Gems' : 'Top Up Gems'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'packs'} className="seg__item" onClick={() => setTab('packs')}>
          {isTh ? 'AI & สล็อตเกาะ' : 'AI & Slots'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} className="seg__item" onClick={() => setTab('history')}>
          {isTh ? 'ประวัติ & โค้ด' : 'History & Code'}
        </button>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {tab === 'cosmetics' ? (
        <div className="gallery">
          {STARDUST_SHOP.map((item) => {
            const owned = unlocked.includes(item.key)
            const isGems = item.currency === 'gems'
            const canAfford = isGems ? gemsBalance >= item.cost : balance >= item.cost
            return (
              <article key={item.key} className={`card ${owned ? 'is-owned' : ''}`}>
                <div className="card__swatch">
                  <span className={`chip ${item.rarity === 'mythic' || item.rarity === 'legendary' ? 'chip--brass' : 'chip--sky'}`}>
                    {item.rarity !== 'rare' ? <Crown size={11} aria-hidden="true" /> : null}
                    {t(`shop.rarity.${item.rarity}` as TKey)} · {t(`shop.cat.${item.category}` as TKey)}
                  </span>
                  <span className="card__orb" style={{ '--c': item.previewColor } as React.CSSProperties} aria-hidden="true" />
                </div>
                <div className="card__body">
                  <h3 className="card__title">{cosmeticName(item, lang)}</h3>
                  <p className="card__text">{cosmeticDescription(item, lang)}</p>
                  {owned ? (
                    <button
                      type="button"
                      className="btn btn--block"
                      style={{ color: 'var(--ok)' }}
                      onClick={() => {
                        onClose()
                        onEquipItem(item)
                      }}
                    >
                      <Check size={15} aria-hidden="true" /> {t('shop.owned')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`btn btn--block ${canAfford && session ? 'btn--primary' : ''}`}
                      disabled={busyKey !== null}
                      aria-busy={busyKey === item.key}
                      onClick={async () => {
                        if (busyKey !== null) return
                        if (!session) {
                          onClose()
                          onOpenAuth()
                          return
                        }
                        if (!canAfford) {
                          if (isGems) setTab('topup')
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
                      {busyKey === item.key ? (
                        t('shop.unlocking')
                      ) : (
                        <>
                          {isGems ? (
                            <Gem size={14} aria-hidden="true" />
                          ) : canAfford || !session ? (
                            <Sparkles size={15} aria-hidden="true" />
                          ) : (
                            <Lock size={14} aria-hidden="true" />
                          )}
                          {session && !canAfford
                            ? isGems
                              ? isTh
                                ? 'เติม Gems'
                                : 'Top Up'
                              : t('shop.notEnough')
                            : t('shop.unlock')}
                          <span className="num">{item.cost}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      ) : tab === 'topup' && onCreateCheckout ? (
        <TopUpTabContent
          session={session}
          repoMode={repoMode}
          packages={topUpPackages}
          loading={topUpLoading}
          onCreateCheckout={onCreateCheckout}
          onOpenAuth={() => {
            onClose()
            onOpenAuth()
          }}
          onOpenRefundPolicy={() => {
            onClose()
            onOpenRefundPolicy?.()
          }}
        />
      ) : tab === 'packs' && onBuyUtilityPack ? (
        <UtilityPacksTabContent
          session={session}
          onBuyPack={onBuyUtilityPack}
          onOpenAuth={() => {
            onClose()
            onOpenAuth()
          }}
        />
      ) : tab === 'history' && onLoadWalletHistory && onRedeemPromoCode ? (
        <WalletHistoryTabContent
          session={session}
          onLoadHistory={onLoadWalletHistory}
          onRedeemCode={onRedeemPromoCode}
        />
      ) : null}
    </Modal>
  )
}

/* ==================== Admin: contests & moderation ==================== */

interface AdminPanelModalProps {
  repoMode: 'supabase' | 'local'
  session: AuthSession | null
  challenges: Challenge[]
  worlds: PublishedWorld[]
  reports?: ContentReport[]
  onClose: () => void
  onToggleDevAdmin?: () => Promise<void>
  onCreateChallenge: (input: CreateChallengeInput) => Promise<void>
  onUpdateStatus: (challengeId: string, status: ChallengeStatus) => Promise<void>
  onFinalize: (challengeId: string) => Promise<void>
  onToggleWorldPublic: (worldId: string, isPublic: boolean) => Promise<void>
  onResolveReport?: (reportId: string, status: Exclude<ContentReportStatus, 'open'>) => Promise<void>
  onOpenAuth: () => void
}

export function AdminPanelModal({
  repoMode,
  session,
  challenges,
  worlds,
  reports = [],
  onClose,
  onToggleDevAdmin,
  onCreateChallenge,
  onUpdateStatus,
  onFinalize,
  onToggleWorldPublic,
  onResolveReport,
  onOpenAuth,
}: AdminPanelModalProps) {
  const { t, lang } = usePrefs()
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

  useEffect(() => setError(''), [])

  const isAdmin = Boolean(session?.profile.is_admin)

  const runAdminAction = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const numberField = (labelKey: TKey, value: number, set: (n: number) => void, min: number, max: number) => (
    <Field label={t(labelKey)}>
      {(id) => (
        <input
          id={id}
          className="input num"
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            const parsed = Number(e.target.value)
            if (Number.isFinite(parsed)) set(parsed)
          }}
          onBlur={() => set(Math.max(min, Math.min(max, Math.round(Number.isFinite(value) ? value : min))))}
        />
      )}
    </Field>
  )

  return (
    <Modal title={t('admin.title')} eyebrow={t('admin.eyebrow')} wide onClose={onClose}>
      {!isAdmin ? (
        <div className="stack">
          <p className="modal__lead">{t('admin.noAccess')}</p>
          {!session ? (
            <button
              type="button"
              className="btn btn--primary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                onClose()
                onOpenAuth()
              }}
            >
              <LogIn size={15} aria-hidden="true" /> {t('nav.signIn')}
            </button>
          ) : null}
          {repoMode === 'local' && session && onToggleDevAdmin ? (
            <button type="button" className="btn btn--primary" style={{ alignSelf: 'flex-start' }} onClick={onToggleDevAdmin}>
              <Shield size={15} aria-hidden="true" /> {t('admin.devToggle')}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {error ? <ErrorNote>{error}</ErrorNote> : null}

          <form
            className="box stack"
            onSubmit={async (e) => {
              e.preventDefault()
              await runAdminAction(async () => {
                const clampInt = (n: number, min: number, max: number) =>
                  Math.max(min, Math.min(max, Math.round(Number.isFinite(n) ? n : min)))
                await onCreateChallenge({
                  slug: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`,
                  title,
                  thai_title: thaiTitle,
                  theme_prompt: prompt,
                  recommended_weather: weather,
                  budget: {
                    maxIslands: clampInt(maxIslands, 1, 12),
                    maxBuildings: clampInt(maxBuildings, 3, 60),
                    maxDecorations: clampInt(maxDecorations, 5, 120),
                    maxLanterns: clampInt(maxLanterns, 3, 80),
                  },
                  durationDays: clampInt(durationDays, 1, 30),
                })
              })
            }}
          >
            <h3 className="section-label" style={{ margin: 0 }}>
              {t('admin.new')}
            </h3>
            <div className="field">
              <span className="field__label">{t('admin.presets')}</span>
              <div className="row">
                {SEASON_THEMES.map((preset) => (
                  <button
                    type="button"
                    key={preset.slugPrefix}
                    className="btn btn--sm"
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
                    {lang === 'th' ? preset.thai_title : preset.title}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid-2">
              <Field label={t('admin.titleEn')}>
                {(id) => <input id={id} className="input" lang="en" value={title} onChange={(e) => setTitle(e.target.value)} required />}
              </Field>
              <Field label={t('admin.titleTh')}>
                {(id) => <input id={id} className="input" lang="th" value={thaiTitle} onChange={(e) => setThaiTitle(e.target.value)} required />}
              </Field>
            </div>
            <Field label={t('admin.prompt')}>
              {(id) => <textarea id={id} className="textarea" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} required />}
            </Field>
            <div className="grid-auto">
              <Field label={t('admin.weather')}>
                {(id) => (
                  <select id={id} className="select" value={weather} onChange={(e) => setWeather(e.target.value as WeatherPreset)}>
                    {WEATHER_LIST.map((w) => (
                      <option key={w.id} value={w.id}>
                        {weatherName(w, lang)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              {numberField('admin.maxIslands', maxIslands, setMaxIslands, 1, 12)}
              {numberField('admin.maxBuildings', maxBuildings, setMaxBuildings, 3, 60)}
              {numberField('admin.maxDecorations', maxDecorations, setMaxDecorations, 5, 120)}
              {numberField('admin.maxLanterns', maxLanterns, setMaxLanterns, 3, 80)}
              {numberField('admin.days', durationDays, setDurationDays, 1, 30)}
            </div>
            <button type="submit" className="btn btn--primary" style={{ alignSelf: 'flex-start' }} disabled={busy} aria-busy={busy}>
              <Plus size={15} aria-hidden="true" /> {t('admin.create')}
            </button>
          </form>

          <section className="stack-sm">
            <h3 className="section-label">{t('admin.all', { n: challenges.length })}</h3>
            <div className="list">
              {challenges.map((ch) => (
                <div key={ch.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                  <div className="list-row__main">
                    <div className="row">
                      <span className="list-row__title">{challengeTitle(ch, lang)}</span>
                      <span className="chip">{t(`arena.status.${ch.status}` as TKey)}</span>
                    </div>
                    <div className="list-row__meta mono">
                      {ch.slug} · {t('admin.budgetLine', { b: ch.budget.maxBuildings, d: ch.budget.maxDecorations })}
                    </div>
                  </div>
                  <div className="row">
                    {ch.status !== 'active' && ch.status !== 'completed' ? (
                      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void runAdminAction(() => onUpdateStatus(ch.id, 'active'))}>
                        {t('admin.open')}
                      </button>
                    ) : null}
                    {ch.status === 'active' ? (
                      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void runAdminAction(() => onUpdateStatus(ch.id, 'voting'))}>
                        {t('admin.toVoting')}
                      </button>
                    ) : null}
                    {ch.status !== 'completed' ? (
                      <button type="button" className="btn btn--sm btn--primary" disabled={busy} onClick={() => void runAdminAction(() => onFinalize(ch.id))}>
                        <Crown size={14} aria-hidden="true" /> {t('admin.finalize')}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="stack-sm">
            <h3 className="section-label">{t('admin.moderation', { n: Math.min(16, worlds.length) })}</h3>
            <div className="list scroll-area">
              {worlds.slice(0, 16).map((w) => (
                <div key={w.id} className="list-row">
                  <div className="list-row__main">
                    <div className="list-row__title row" style={{ gap: '0.4rem' }}>
                      <span>{w.title}</span>
                      {!w.is_public ? <span className="chip">{lang === 'th' ? 'ซ่อนอยู่' : 'Hidden'}</span> : null}
                    </div>
                    <div className="list-row__meta">
                      @{w.owner_username} · {t('common.elo', { n: w.elo_rating })}
                    </div>
                  </div>
                  <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void runAdminAction(() => onToggleWorldPublic(w.id, !w.is_public))}>
                    {w.is_public ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                    {w.is_public ? t('admin.hide') : t('admin.show')}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {reports.length > 0 && onResolveReport ? (
            <section className="stack-sm">
              <h3 className="section-label row" style={{ gap: '0.35rem' }}>
                <Flag size={14} aria-hidden="true" />{' '}
                {lang === 'th' ? `รายการแจ้งรายงานเนื้อหา (${reports.length})` : `Content reports (${reports.length})`}
              </h3>
              <div className="list scroll-area" style={{ maxHeight: '12rem' }}>
                {reports.map((rep) => (
                  <div key={rep.id} className="list-row">
                    <div className="list-row__main">
                      <div className="list-row__title">
                        [{rep.target_type}] {rep.reason}
                      </div>
                      <div className="list-row__meta mono">
                        {rep.target_id.slice(0, 12)} · {rep.status}
                      </div>
                    </div>
                    {rep.status === 'open' ? (
                      <div className="row">
                        <button type="button" className="btn btn--sm btn--primary" disabled={busy} onClick={() => void runAdminAction(() => onResolveReport(rep.id, 'resolved'))}>
                          {lang === 'th' ? 'จัดการแล้ว' : 'Resolve'}
                        </button>
                        <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => void runAdminAction(() => onResolveReport(rep.id, 'dismissed'))}>
                          {lang === 'th' ? 'ยกคำร้อง' : 'Dismiss'}
                        </button>
                      </div>
                    ) : (
                      <span className="chip">{rep.status}</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </Modal>
  )
}
