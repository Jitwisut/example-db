import { Camera, Pause, Play, Redo2, ScrollText, Share2, Undo2, WandSparkles, Workflow, X } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type AppRoute, navigateTo, parseRoute } from './app/router'
import { isItemUnlocked } from './domain/cosmetics'
import { layoutSharedSky } from './domain/elo'
import { TriggerRuntime } from './domain/triggers'
import { ACTIVE_SEASON_DEFAULT, TOPUP_PACKAGES } from './domain/wallet'
import { ProceduralAudioEngine } from './engine/audio'
import { CastleSceneController, type PlacementCommitPayload } from './engine/CastleSceneController'
import { type CatalogItem, findCatalogItem } from './engine/catalog'
import { WEATHER_LIST, WEATHER_PRESETS } from './engine/weather'
import { type AuthSession, getRepository, sanitizeSlug } from './services'
import {
  BLITZ_THEMES,
  SkyBlitzController,
  createBlitzStarterSnapshot,
  generateRoomCode,
  sanitizeRoomCode,
} from './services/realtimeBlitz'
import { CastleDbClient } from './sql/client'
import { exportSqlScroll } from './sql/engine'
import { planQuery } from './sql/queryPlanner'
import type {
  ActionLogRow,
  BlitzRoomState,
  BlueprintItem,
  Challenge,
  ChallengeEntry,
  ContentReport,
  CosmeticItem,
  DuelMatchup,
  DuelVoteResult,
  EntitySelection,
  GuestLantern,
  MagicSpellResult,
  PublishedWorld,
  SeasonInfo,
  SeasonProgress,
  SkyBridge,
  SkyGuild,
  SkyNode,
  StatementResult,
  TableSchemaInfo,
  TemplateId,
  TopUpPackage,
  TriggerEventType,
  WeatherPreset,
  WorldSnapshot,
  WorldTriggerRow,
} from './sql/types'
import { computeWorldStats } from './sql/validator'
import { BuildDock } from './ui/BuildDock'
import { InspectorPopover } from './ui/InspectorPopover'
import { LegalModal, ReportContentModal, type LegalDocTab } from './ui/LegalModals'
import { AuthShareModal, CaptureModal, ExploreModal, GuestLanternModal, TemplateModal } from './ui/Modals'
import type { ShopTab } from './ui/Phase2Modals'
import { IconButton } from './ui/kit'
import { CrownHorizonPopup, SharedSkyHud } from './ui/SharedSkyHud'
import { VisitorBar } from './ui/VisitorBar'
import {
  BottomRightBar,
  CameraTools,
  GameMenu,
  HomeMenu,
  LeftNavRail,
  type NavTarget,
  type ShellMode,
  Toast,
  TopBar,
} from './ui/Shell'
import { ECONOMY } from './domain/cosmetics'
import { blitzThemeTitle, catalogName, challengeTitle, cosmeticName, weatherName } from './i18n/content'
import { friendlyError, friendlyErrorKey } from './i18n/errors'
import { usePrefs } from './i18n/prefs'
import type { TKey } from './i18n/th'

const ArchitectRuneDrawer = lazy(() => import('./ui/ArchitectRuneDrawer').then((m) => ({ default: m.ArchitectRuneDrawer })))
const BlitzOverlay = lazy(() => import('./ui/BlitzOverlay').then((m) => ({ default: m.BlitzOverlay })))
const CloudDuelOverlay = lazy(() => import('./ui/CloudDuelOverlay').then((m) => ({ default: m.CloudDuelOverlay })))
const GuildBridgeModal = lazy(() => import('./ui/GuildBridgeModal').then((m) => ({ default: m.GuildBridgeModal })))
const LivingTriggersDrawer = lazy(() => import('./ui/LivingTriggersDrawer').then((m) => ({ default: m.LivingTriggersDrawer })))
const MagicWandBar = lazy(() => import('./ui/MagicWandBar').then((m) => ({ default: m.MagicWandBar })))
const AdminPanelModal = lazy(() => import('./ui/Phase2Modals').then((m) => ({ default: m.AdminPanelModal })))
const ArenaModal = lazy(() => import('./ui/Phase2Modals').then((m) => ({ default: m.ArenaModal })))
const ShopModal = lazy(() => import('./ui/Phase2Modals').then((m) => ({ default: m.ShopModal })))
const SeasonPassModal = lazy(() => import('./ui/SeasonPassModal').then((m) => ({ default: m.SeasonPassModal })))
const MarketplaceModal = lazy(() => import('./ui/MarketplaceModal').then((m) => ({ default: m.MarketplaceModal })))

export function App() {
  const repo = useMemo(() => getRepository(), [])
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const labelsRef = useRef<HTMLDivElement | null>(null)
  const sceneRef = useRef<CastleSceneController | null>(null)
  const dbRef = useRef<CastleDbClient | null>(null)

  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname))
  const [session, setSession] = useState<AuthSession | null>(null)
  const [sessionReady, setSessionReady] = useState(false)
  const [ready, setReady] = useState(false)

  // World state (Phase 1)
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null)
  const [actionLog, setActionLog] = useState<ActionLogRow[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [publishedWorld, setPublishedWorld] = useState<PublishedWorld | null>(null)
  const [guestLanterns, setGuestLanterns] = useState<GuestLantern[]>([])

  // Selection & placement state
  const [selection, setSelection] = useState<EntitySelection | null>(null)
  const [selectedGuestLantern, setSelectedGuestLantern] = useState<GuestLantern | null>(null)
  const [activePlaceItem, setActivePlaceItem] = useState<CatalogItem | null>(null)
  const [placeColor, setPlaceColor] = useState('red')
  const [placeScale, setPlaceScale] = useState(1.0)
  const [isMoving, setIsMoving] = useState(false)

  // Phase 2: Shared Sky, Weekly Build-Off, Blind 1v1 Duel, Stardust Shop & Admin
  const [skyNodes, setSkyNodes] = useState<SkyNode[]>([])
  const [selectedSkyNode, setSelectedSkyNode] = useState<SkyNode | null>(null)
  const [challenges, setChallenges] = useState<Challenge[]>([])
  const [activeChallenge, setActiveChallenge] = useState<Challenge | null>(null)
  const activeChallengeRef = useRef<Challenge | null>(null)
  activeChallengeRef.current = activeChallenge
  const [challengeEntries, setChallengeEntries] = useState<ChallengeEntry[]>([])
  const [challengeBuildMode, setChallengeBuildMode] = useState<Challenge | null>(null)

  const [duelMatchup, setDuelMatchup] = useState<DuelMatchup | null>(null)
  const [duelLoading, setDuelLoading] = useState(false)
  const [duelSide, setDuelSide] = useState<'A' | 'B' | 'both'>('A')
  const [duelVoting, setDuelVoting] = useState(false)
  const [duelResult, setDuelResult] = useState<DuelVoteResult | null>(null)
  const recentDuelPairsRef = useRef<string[]>([])

  // Architect Rune (SQL) state
  const [runeOpen, setRuneOpen] = useState(false)
  const [tickerEnabled, setTickerEnabled] = useState(true)
  const [lastSqlTick, setLastSqlTick] = useState('')
  const [sqlRunning, setSqlRunning] = useState(false)
  const [sqlStatus, setSqlStatus] = useState('')
  const [sqlErr, setSqlErr] = useState(false)
  const [lastSqlResult, setLastSqlResult] = useState<StatementResult | null>(null)
  const [schemaTables, setSchemaTables] = useState<TableSchemaInfo[]>([])

  // Camera & HUD toggles
  const [autoOrbit, setAutoOrbit] = useState(true)
  const [lampTags, setLampTags] = useState(false)
  const [buildDrawerOpen, setBuildDrawerOpen] = useState(true)
  const [hudHidden, setHudHidden] = useState(false)

  // Time-Lapse Replay state
  const [timeLapseOpen, setTimeLapseOpen] = useState(false)
  const [timeLapsePlaying, setTimeLapsePlaying] = useState(false)
  const [timeLapseStep, setTimeLapseStep] = useState(0)
  const [timeLapseSpeed, setTimeLapseSpeed] = useState(1)

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [lanternModalOpen, setLanternModalOpen] = useState(false)
  const [captureModalOpen, setCaptureModalOpen] = useState(false)
  const [exploreOpen, setExploreOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [arenaOpen, setArenaOpen] = useState(false)
  const [shopOpen, setShopOpen] = useState(false)
  const [shopInitialTab, setShopInitialTab] = useState<ShopTab>('cosmetics')
  const [adminOpen, setAdminOpen] = useState(false)

  // Phase 1–4 Monetization, Trust, Season Pass & Creator Marketplace state
  const [topUpPackages, setTopUpPackages] = useState<TopUpPackage[]>(repo.mode === 'local' ? TOPUP_PACKAGES : [])
  const [topUpLoading, setTopUpLoading] = useState(false)
  const [legalModal, setLegalModal] = useState<{ open: boolean; tab: LegalDocTab }>({ open: false, tab: 'privacy' })
  const [reportTarget, setReportTarget] = useState<{ type: 'world' | 'lantern' | 'guild'; id: string; label: string } | null>(null)
  const [seasonOpen, setSeasonOpen] = useState(false)
  const [seasonData, setSeasonData] = useState<{ season: SeasonInfo; progress: SeasonProgress }>({
    season: ACTIVE_SEASON_DEFAULT,
    progress: {
      season_id: ACTIVE_SEASON_DEFAULT.id,
      xp: 0,
      has_premium: false,
      claimed_free_levels: [],
      claimed_premium_levels: [],
    },
  })
  const [marketOpen, setMarketOpen] = useState(false)
  const [blueprints, setBlueprints] = useState<BlueprintItem[]>([])
  const [adminReports, setAdminReports] = useState<ContentReport[]>([])
  const [adminWorlds, setAdminWorlds] = useState<PublishedWorld[]>([])

  // Phase 3: Magic Wand, Living Triggers, Sky Bridges & Guilds, Sky Blitz & Procedural Audio
  const [wandOpen, setWandOpen] = useState(false)
  const [externalRuneSql, setExternalRuneSql] = useState<{ sql: string; seq: number } | null>(null)
  const [triggersOpen, setTriggersOpen] = useState(false)
  const triggerRuntimeRef = useRef<TriggerRuntime>(new TriggerRuntime())

  const [skyBridges, setSkyBridges] = useState<SkyBridge[]>([])
  const [skyGuilds, setSkyGuilds] = useState<SkyGuild[]>([])
  const [myWorlds, setMyWorlds] = useState<PublishedWorld[]>([])
  const [socialModal, setSocialModal] = useState<{ open: boolean; tab: 'bridges' | 'guilds'; targetWorldId: string | null }>({
    open: false,
    tab: 'bridges',
    targetWorldId: null,
  })
  const [activeGuildFilter, setActiveGuildFilter] = useState<string | null>(null)

  const blitzSelfIdRef = useRef<string>(`p_${Math.random().toString(36).slice(2, 9)}`)
  const blitzRef = useRef<SkyBlitzController | null>(null)
  const serverBlitzMatchIdRef = useRef<string | null>(null)
  const blitzRpcChainRef = useRef<Promise<void>>(Promise.resolve())
  const blitzRewardClaimingRef = useRef<boolean>(false)
  const blitzLastTourKeyRef = useRef<string>('')
  const blitzLastTickSecRef = useRef<string>('')
  const blitzLastPhaseRef = useRef<string>('')
  const [blitzState, setBlitzState] = useState<BlitzRoomState | null>(null)
  const [blitzRunNonce, setBlitzRunNonce] = useState(0)

  const duelSeqRef = useRef(0)
  const pendingEquipRef = useRef<CosmeticItem | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const audioRef = useRef<ProceduralAudioEngine | null>(null)
  const [audioMuted, setAudioMuted] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('cac_audio_muted_v1') === '1'
    } catch {
      return false
    }
  })

  const [exploreWorlds, setExploreWorlds] = useState<PublishedWorld[]>([])
  const [exploreLoading, setExploreLoading] = useState(false)
  const [exploreSort, setExploreSort] = useState<'popular' | 'recent'>('popular')

  const { t, lang, reducedMotion } = usePrefs()
  const tRef = useRef(t)
  tRef.current = t
  const langRef = useRef(lang)
  langRef.current = lang
  const colorLabel = (id: string) => {
    const key = `color.${id}` as TKey
    const roofKey = `roof.${id}` as TKey
    const v = t(key)
    return v === key ? (t(roofKey) === roofKey ? id : t(roofKey)) : v
  }
  const [menuOpen, setMenuOpen] = useState(false)

  // Toast feedback
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null)
  const notify = useCallback((text: string, err = false) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ text, err })
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null
      setToast((cur) => (cur?.text === text ? null : cur))
    }, 3600)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  const isFramed = typeof window !== 'undefined' && window.top !== window.self
  const isEmbedMode = route.kind === 'embed_slug'
  const isVisitorMode = route.kind === 'visit_slug' || route.kind === 'visit_user' || isEmbedMode
  const isHomeHero = route.kind === 'home'
  const isSkyMode = route.kind === 'sky'
  const isDuelMode = route.kind === 'duel'
  const isBlitzMode = route.kind === 'blitz'
  const isBuilderMode = !isHomeHero && !isVisitorMode && !isSkyMode && !isDuelMode && !isBlitzMode
  const canEditIsland = isBuilderMode || (isBlitzMode && blitzState?.phase === 'building')
  const isOwnerOfPublished = Boolean(session && publishedWorld && session.userId === publishedWorld.owner_id)
  const canSubmitOrSellWorld = isBuilderMode && (!publishedWorld || !session || publishedWorld.owner_id === session.userId)
  const unlockedItems = session?.profile.unlocked_items ?? []
  const unlockedItemsRef = useRef<readonly string[]>(unlockedItems)
  unlockedItemsRef.current = unlockedItems
  const snapshotRef = useRef<WorldSnapshot | null>(null)
  snapshotRef.current = snapshot
  const isVisitorRef = useRef(isVisitorMode)
  isVisitorRef.current = isVisitorMode
  const routeRef = useRef<AppRoute>(route)
  routeRef.current = route
  const loadedOriginRef = useRef<'none' | 'builder' | 'visitor' | 'blitz'>('none')
  const sessionRef = useRef<AuthSession | null>(session)
  sessionRef.current = session
  const publishedWorldRef = useRef<PublishedWorld | null>(publishedWorld)
  publishedWorldRef.current = publishedWorld
  const activeGuildFilterRef = useRef<string | null>(activeGuildFilter)
  activeGuildFilterRef.current = activeGuildFilter

  const stats = useMemo(
    () =>
      snapshot
        ? computeWorldStats(snapshot)
        : { islands: 0, buildings: 0, decorations: 0, residents: 0, lanterns: 0, routes: 0, maxAltitude: 1200 },
    [snapshot],
  )

  // Sync browser popstate
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Keyboard shortcut ⌘K / Ctrl+K for Architect Rune Mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (isBuilderMode) setRuneOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isBuilderMode])

  // Auth listener + handle Stripe Checkout return query params (?topup=success|cancelled)
  useEffect(() => {
    let active = true
    let topupTimer: ReturnType<typeof setTimeout> | null = null
    repo
      .getSession()
      .then((s) => {
        if (active) {
          setSession(s)
          setSessionReady(true)
        }
      })
      .catch(() => {
        if (active) setSessionReady(true)
      })
    const params = new URLSearchParams(window.location.search)
    const topupStatus = params.get('topup')
    if (topupStatus) setShopInitialTab('topup')
    if (topupStatus === 'success') {
      notify(tRef.current('topup.webhookPending'))
      window.history.replaceState({}, '', window.location.pathname)
      topupTimer = setTimeout(() => {
        repo.getSession().then((s) => {
          if (active) setSession(s)
        }).catch(() => {})
      }, 2200)
    } else if (topupStatus === 'cancelled' || topupStatus === 'cancel') {
      notify(tRef.current('topup.cancelled'))
      window.history.replaceState({}, '', window.location.pathname)
    }
    const unsub = repo.onAuthChange((s) => {
      if (!active) return
      const prevUid = sessionRef.current?.userId ?? null
      const nextUid = s?.userId ?? null
      setSession(s)
      setSessionReady(true)
      if (prevUid !== nextUid) {
        const curKind = routeRef.current.kind
        const inVisitor = curKind === 'visit_slug' || curKind === 'visit_user' || curKind === 'embed_slug'
        if (!inVisitor && publishedWorldRef.current && publishedWorldRef.current.owner_id !== nextUid) {
          setPublishedWorld(null)
        }
      }
    })
    return () => {
      active = false
      if (topupTimer) clearTimeout(topupTimer)
      unsub()
    }
  }, [repo, notify])

  // Procedural Web Audio lifecycle (unlock on first user gesture)
  useEffect(() => {
    const engine = new ProceduralAudioEngine()
    audioRef.current = engine
    setAudioMuted(engine.isMuted())
    const unlockOnGesture = () => {
      if (engine.unlock() || engine.isRunning()) {
        window.removeEventListener('pointerdown', unlockOnGesture)
        window.removeEventListener('keydown', unlockOnGesture)
      }
    }
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true })
    window.addEventListener('keydown', unlockOnGesture, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture)
      window.removeEventListener('keydown', unlockOnGesture)
      engine.dispose()
      audioRef.current = null
    }
  }, [])

  // Accessibility & language hooks into the 3D scene
  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion)
  }, [reducedMotion, ready])

  useEffect(() => {
    sceneRef.current?.setLabelText({
      blitzStats: (b, d) => t('blitz.label.stats', { b, d }),
      skyMeta: (alt, elo) => `${t('common.meters', { n: alt })} · ${t('common.elo', { n: elo })}`,
    })
  }, [t, ready])

  // Keep ambient audio matched to active weather
  useEffect(() => {
    if (snapshot?.meta.weather) {
      audioRef.current?.setWeather(snapshot.meta.weather)
    }
  }, [snapshot?.meta.weather])

  // Dispatch Living Triggers reactively in /build and /visit/:slug
  const fireLivingTriggers = useCallback(
    async (
      eventType: TriggerEventType,
      ctx: { weather?: WeatherPreset } = {},
      opts: {
        snapshotOverride?: WorldSnapshot
        singleTrigger?: WorldTriggerRow
        ignoreCooldown?: boolean
        ignoreCondition?: boolean
      } = {},
    ) => {
      const db = dbRef.current
      const scene = sceneRef.current
      const snap = opts.snapshotOverride ?? snapshotRef.current
      if (!db || !scene || !snap) return
      const list = opts.singleTrigger ? [opts.singleTrigger] : (snap.triggers ?? [])
      if (list.length === 0) return

      const startedInVisitor = isVisitorRef.current
      const startedInBlitz = Boolean(blitzRef.current)

      const outcomes = await triggerRuntimeRef.current.dispatch(
        eventType,
        list,
        async (sql, tr) => {
          const res = await db.runSql(sql, undefined, {
            source: 'trigger',
            summary: `Trigger: ${tr.name}`,
            skipLog: true,
            unlockedItems: startedInVisitor ? undefined : unlockedItemsRef.current,
          })
          // Never apply/save stale trigger output if route mode switched while SQL was running
          if (isVisitorRef.current !== startedInVisitor || Boolean(blitzRef.current) !== startedInBlitz) {
            return { ok: false, error: 'Route changed' }
          }
          if (res.ok) {
            setSnapshot(res.snapshot)
            scene.applySnapshot(res.snapshot, { animate: true })
            setLastSqlTick(`${tr.name}: ${sql.replace(/\s+/g, ' ').slice(0, 72)}`)
            if (!startedInVisitor && !startedInBlitz) {
              repo.saveLocalDraft(res.snapshot, res.actionLog)
            }
          }
          return { ok: res.ok, error: res.run.error }
        },
        ctx,
        { ignoreCooldown: opts.ignoreCooldown, ignoreCondition: opts.ignoreCondition },
      )

      const fired = outcomes.filter((o) => o.ok)
      if (fired.length > 0) {
        audioRef.current?.playTriggerFire()
        notify(tRef.current('toast.ruleFired', { names: fired.map((f) => f.trigger.name).join(', ') }))
      }
    },
    [notify, repo],
  )

  // Periodic 15-second Living Trigger timer
  useEffect(() => {
    if (!isBuilderMode && !isVisitorMode) return
    const hasTimerTrigger = Boolean(
      snapshot?.triggers?.some((t) => t.enabled && t.event_type === 'on_timer_15s'),
    )
    if (!hasTimerTrigger) return
    const id = setInterval(() => {
      void fireLivingTriggers('on_timer_15s')
    }, 15000)
    return () => clearInterval(id)
  }, [isBuilderMode, isVisitorMode, snapshot?.triggers, fireLivingTriggers])

  const refreshSocialSkyData = useCallback(async () => {
    const [bridges, guilds, mine] = await Promise.all([
      repo.listSkyBridges(),
      repo.listSkyGuilds(),
      repo.getMyWorlds().catch(() => []),
    ])
    setSkyBridges(bridges)
    setSkyGuilds(guilds)
    setMyWorlds(mine)
    return { bridges, guilds }
  }, [repo])

  const refreshSharedSkyData = useCallback(async () => {
    const worlds = await repo.listSharedSkyWorlds(30)
    const nodes = layoutSharedSky(worlds, 30)
    setSkyNodes(nodes)
    return nodes
  }, [repo])

  const refreshChallengesData = useCallback(async () => {
    const list = await repo.listChallenges()
    setChallenges(list)
    const act = list.find((c) => c.status === 'active' || c.status === 'voting') ?? list[0] ?? null
    setActiveChallenge(act)
    if (act) {
      const ents = await repo.listChallengeEntries(act.id)
      setChallengeEntries(ents)
    } else {
      setChallengeEntries([])
    }
    return act
  }, [repo])

  const loadNextDuel = useCallback(
    async (challengeOverride?: Challenge | null) => {
      const seq = ++duelSeqRef.current
      setDuelLoading(true)
      setDuelResult(null)
      try {
        const ch = challengeOverride ?? activeChallengeRef.current ?? (await repo.getActiveChallenge())
        if (seq !== duelSeqRef.current) return
        if (!ch) {
          setDuelMatchup(null)
          return
        }
        const pair = await repo.getNextDuelMatchup(ch.id, recentDuelPairsRef.current)
        if (seq !== duelSeqRef.current) return
        setDuelMatchup(pair)
        if (pair && sceneRef.current) {
          const key = [pair.entryA.id, pair.entryB.id].sort().join('::')
          recentDuelPairsRef.current = [key, ...recentDuelPairsRef.current.slice(0, 8)]
          setDuelSide('A')
          sceneRef.current.enterDuelMode(
            pair.entryA.world.snapshot,
            pair.entryB.world.snapshot,
            ch.recommended_weather,
            { a: tRef.current('duel.contenderA'), b: tRef.current('duel.contenderB') },
          )
        }
      } catch (err) {
        if (seq === duelSeqRef.current) notify(friendlyError(err, tRef.current), true)
      } finally {
        if (seq === duelSeqRef.current) setDuelLoading(false)
      }
    },
    [notify, repo],
  )

  const commitUiMutation = useCallback(
    async (sql: string, params: (string | number | null)[], summary: string) => {
      const db = dbRef.current
      const scene = sceneRef.current
      if (!db || !scene) return null
      const res = await db.uiMutation(sql, params, summary)
      if (!res.ok) {
        notify(res.error ?? tRef.current('err.sql'), true)
        return null
      }
      setSnapshot(res.snapshot)
      setActionLog(res.actionLog)
      setCanUndo(res.canUndo)
      setCanRedo(res.canRedo)
      setLastSqlTick(res.sqlText)
      scene.applySnapshot(res.snapshot, { animate: true })
      if (blitzRef.current) {
        blitzRef.current.updateSelfSnapshot(res.snapshot)
      } else if (!isVisitorMode) {
        repo.saveLocalDraft(res.snapshot, res.actionLog)
      }
      return res
    },
    [isVisitorMode, notify, repo],
  )

  // Handle placement commit coming from Three.js pointer click
  const commitPlacementRef = useRef<(payload: PlacementCommitPayload) => void>(() => {})
  commitPlacementRef.current = async (payload) => {
    if (!canEditIsland) return
    const { item, islandId, x, z, yOffset, rotY, scale, color, movingEntity } = payload

    if (movingEntity) {
      if (movingEntity.table === 'buildings') {
        const res = await commitUiMutation(
          'UPDATE buildings SET island_id = ?, x = ?, z = ?, rot_y = ? WHERE id = ?;',
          [islandId, x, z, rotY, movingEntity.id],
          t('log.moveBuilding', { id: movingEntity.id }),
        )
        if (res?.ok) {
          audioRef.current?.playPlace()
          notify(t('toast.movedBuilding'))
        }
      } else if (movingEntity.table === 'decorations') {
        const res = await commitUiMutation(
          'UPDATE decorations SET island_id = ?, x = ?, z = ?, y_offset = ?, rot_y = ? WHERE id = ?;',
          [islandId, x, z, yOffset, rotY, movingEntity.id],
          t('log.moveDecoration', { id: movingEntity.id }),
        )
        if (res?.ok) {
          audioRef.current?.playPlace()
          notify(t('toast.movedDecoration'))
        }
      }
      setActivePlaceItem(null)
      setIsMoving(false)
      return
    }

    if (item.category === 'building') {
      const res = await commitUiMutation(
        'INSERT INTO buildings (island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?);',
        [islandId, item.label, item.kind, color, x, z, rotY, scale],
        t('log.placeBuilding', { name: catalogName(item, lang) }),
      )
      if (res?.ok) {
        audioRef.current?.playPlace()
        notify(t('toast.placed', { name: catalogName(item, lang) }))
      }
    } else if (item.category === 'decoration') {
      const res = await commitUiMutation(
        'INSERT INTO decorations (island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (?, ?, ?, ?, ?, ?, ?, ?);',
        [islandId, item.kind, color, x, z, yOffset, rotY, scale],
        t('log.placeDecoration', { name: catalogName(item, lang) }),
      )
      if (res?.ok) {
        audioRef.current?.playPlace()
        notify(t('toast.placed', { name: catalogName(item, lang) }))
      }
    } else if (item.category === 'lantern') {
      const res = await commitUiMutation(
        'INSERT INTO lanterns (building_id, island_id, brightness, active, color, x, z) VALUES (NULL, ?, 0.9, 1, ?, ?, ?);',
        [islandId, color, x, z],
        t('log.placeLantern', { color: colorLabel(color) }),
      )
      if (res?.ok) {
        audioRef.current?.playLantern()
        notify(t('toast.lanternPlaced'))
      }
    }
  }

  const fireTriggerRef = useRef(fireLivingTriggers)
  fireTriggerRef.current = fireLivingTriggers

  // Boot Three.js + SQLite Worker once
  useEffect(() => {
    if (!canvasRef.current || !labelsRef.current) return
    const db = new CastleDbClient()
    dbRef.current = db

    const scene = new CastleSceneController(canvasRef.current, labelsRef.current, {
      onSelectEntity: (sel) => {
        setSelection(sel)
        if (sel) {
          setSelectedGuestLantern(null)
          setSelectedSkyNode(null)
          if (sel.table === 'lanterns') {
            audioRef.current?.playLantern()
            void fireTriggerRef.current('on_lantern_click')
          }
        }
      },
      onSelectGuestLantern: (gl) => {
        setSelectedGuestLantern(gl)
        if (gl) {
          setSelection(null)
          setSelectedSkyNode(null)
          audioRef.current?.playLantern()
        }
      },
      onSelectSkyNode: (node) => {
        setSelectedSkyNode(node)
        if (node) {
          setSelection(null)
          setSelectedGuestLantern(null)
        }
      },
      onCommitPlacement: (payload) => commitPlacementRef.current(payload),
      onPlacementStateChange: (active) => {
        if (!active) {
          setActivePlaceItem(null)
          setIsMoving(false)
        }
      },
    })
    sceneRef.current = scene
    setReady(true)

    return () => {
      blitzRef.current?.dispose()
      blitzRef.current = null
      scene.dispose()
      db.dispose()
      sceneRef.current = null
      dbRef.current = null
    }
  }, [])

  // Load scene & data whenever route changes (wait for initial session resolution so /build/:slug & /blitz know auth state)
  useEffect(() => {
    if (!ready || !sessionReady || !dbRef.current || !sceneRef.current) return
    const db = dbRef.current
    const scene = sceneRef.current
    let cancelled = false

    async function loadForRoute() {
      if (route.kind !== 'duel') {
        duelSeqRef.current++
      }
      scene.cancelPlacement(false)
      scene.clearSqlViz()
      setSelection(null)
      setSelectedGuestLantern(null)
      setSelectedSkyNode(null)
      setTimeLapseOpen(false)
      setTimeLapsePlaying(false)
      setWandOpen(false)
      setTriggersOpen(false)
      triggerRuntimeRef.current.resetCooldowns()

      // Clean up any previous Sky Blitz controller when leaving or changing room
      if (blitzRef.current) {
        blitzRef.current.dispose()
        blitzRef.current = null
        serverBlitzMatchIdRef.current = null
        blitzRpcChainRef.current = Promise.resolve()
        blitzRewardClaimingRef.current = false
        blitzLastTourKeyRef.current = ''
        blitzLastTickSecRef.current = ''
        blitzLastPhaseRef.current = ''
        setBlitzState(null)
      }

      // Route-triggered modals
      setExploreOpen(route.kind === 'explore')
      setArenaOpen(route.kind === 'arena')
      if (route.kind === 'shop') {
        setShopOpen(true)
      } else {
        setShopOpen(false)
      }
      setAdminOpen(route.kind === 'admin')
      setSeasonOpen(route.kind === 'season')
      setMarketOpen(route.kind === 'market')

      // Dedicated Phase 2 Full-Screen 3D Modes
      if (route.kind === 'sky') {
        setRuneOpen(false)
        const [nodes, social] = await Promise.all([refreshSharedSkyData(), refreshSocialSkyData()])
        if (!cancelled) {
          scene.enterSharedSkyMode(nodes)
          scene.syncSharedSkySocial(social.bridges, social.guilds, activeGuildFilterRef.current)
        }
        return
      }

      if (route.kind === 'duel') {
        setRuneOpen(false)
        const ch = await refreshChallengesData()
        if (!cancelled) await loadNextDuel(ch)
        return
      }

      // Dedicated Phase 3 Real-Time 10-Minute Sky Blitz Mode (/blitz)
      if (route.kind === 'blitz') {
        setRuneOpen(false)
        const roomCode = route.roomCode ? sanitizeRoomCode(route.roomCode) : generateRoomCode()
        const theme = BLITZ_THEMES[0]
        const curSession = sessionRef.current
        const myName = curSession?.profile.display_name || curSession?.profile.username || 'Sky Architect'
        if (curSession?.userId) {
          blitzSelfIdRef.current = curSession.userId
        }
        const starter = createBlitzStarterSnapshot(`${myName}'s Keep`, theme.recommendedWeather)
        const opened = await db.openSnapshot(starter, [])
        if (cancelled) return
        loadedOriginRef.current = 'blitz'
        blitzRpcChainRef.current = Promise.resolve()
        blitzRewardClaimingRef.current = false
        setPublishedWorld(null)
        setGuestLanterns([])
        scene.syncGuestLanterns([], false)
        scene.setChampionCrown(null)
        setSnapshot(opened.snapshot)
        setActionLog(opened.actionLog)
        setCanUndo(false)
        setCanRedo(false)
        scene.applySnapshot(opened.snapshot, { animate: false })

        // Wire server-authoritative Blitz match in Supabase mode when signed in
        serverBlitzMatchIdRef.current = null
        if (repo.mode === 'supabase' && curSession) {
          const match = route.roomCode
            ? (await repo.joinServerBlitzMatch?.(roomCode).catch(() => null)) ??
              (await repo.createServerBlitzMatch?.(roomCode, theme.id, 180).catch(() => null))
            : await repo.createServerBlitzMatch?.(roomCode, theme.id, 180).catch(() => null)
          if (cancelled) return
          serverBlitzMatchIdRef.current = match?.id ?? null
        }

        const supaClient = (repo.getRealtimeClient?.() as SupabaseClient | null) ?? null
        const ctrl = new SkyBlitzController({
          roomCode,
          selfId: blitzSelfIdRef.current,
          selfName: myName,
          initialSnapshot: opened.snapshot,
          theme,
          durationSec: 180,
          botsEnabled: true,
          supabaseClient: supaClient,
          onStateChange: (next) => setBlitzState(next),
        })
        blitzRef.current = ctrl
        const initial = ctrl.getState()
        blitzLastPhaseRef.current = initial.phase
        setBlitzState(initial)
        scene.enterBlitzMode(initial.players, blitzSelfIdRef.current, initial.theme.recommendedWeather)
        return
      }

      // Single-island modes: refresh Crown Sky Top 3 for distant horizon in /build
      const nodes = await refreshSharedSkyData()
      if (cancelled) return
      const top3 = nodes.slice(0, 3)

      if (route.kind === 'visit_slug' || route.kind === 'visit_user' || route.kind === 'embed_slug') {
        setRuneOpen(false)
        scene.enterSingleMode([])
        const world =
          route.kind === 'visit_slug' || route.kind === 'embed_slug'
            ? await repo.getWorldBySlug(route.slug)
            : await repo.getWorldByUsername(route.username)
        if (cancelled) return
        if (!world) {
          notify(tRef.current('toast.visitNotFound'), true)
          if (route.kind !== 'embed_slug') navigateTo('/')
          return
        }
        const trophies = await repo.listWorldTrophies(world.id).catch(() => [])
        if (cancelled) return
        setPublishedWorld({ ...world, trophies })
        const opened = await db.openSnapshot(world.snapshot, world.action_log)
        if (cancelled) return
        loadedOriginRef.current = 'visitor'
        setSnapshot(opened.snapshot)
        setActionLog(opened.actionLog)
        setCanUndo(false)
        setCanRedo(false)
        scene.applySnapshot(opened.snapshot, { animate: false })
        scene.setChampionCrown(world.crown_rank)
        scene.resetCamera(0)
        repo.incrementVisit(world.id).catch(() => {})
        const gls = await repo.listGuestLanterns(world.id)
        if (!cancelled) {
          setGuestLanterns(gls)
          scene.syncGuestLanterns(gls, false)
          // Fire host's on_visit Living Triggers ephemerally for the visitor!
          void fireTriggerRef.current('on_visit', {}, { snapshotOverride: opened.snapshot })
        }
        return
      }

      // Builder / Home / Modal-over-Builder route
      scene.enterSingleMode(route.kind === 'home' ? [] : top3)

      if (route.kind === 'build' && route.slug) {
        const w = await repo.getWorldBySlug(route.slug)
        if (cancelled) return
        if (w) {
          const curSession = sessionRef.current
          if (!curSession || w.owner_id !== curSession.userId) {
            notify(
              langRef.current === 'th'
                ? 'เกาะนี้เป็นของผู้อื่น — เปิดในโหมดเยี่ยมชมแทน'
                : 'Opening another player’s island in Visitor mode.',
            )
            navigateTo(`/visit/${w.slug}`)
            return
          }
          setPublishedWorld(w)
          const opened = await db.openSnapshot(w.snapshot, w.action_log)
          if (cancelled) return
          loadedOriginRef.current = 'builder'
          setSnapshot(opened.snapshot)
          setActionLog(opened.actionLog)
          setCanUndo(opened.canUndo)
          setCanRedo(opened.canRedo)
          scene.applySnapshot(opened.snapshot, { animate: false })
          scene.setChampionCrown(w.crown_rank)
          scene.resetCamera(0)
          const gls = await repo.listGuestLanterns(w.id)
          if (!cancelled) {
            setGuestLanterns(gls)
            scene.syncGuestLanterns(gls, false)
          }
          return
        }
      }

      // Preserve current builder world ONLY when the DB actually holds a builder world (never visitor/blitz snapshots)
      const isModalOverlayRoute =
        route.kind === 'explore' ||
        route.kind === 'arena' ||
        route.kind === 'shop' ||
        route.kind === 'market' ||
        route.kind === 'season' ||
        route.kind === 'admin'
      if (isModalOverlayRoute && snapshotRef.current && loadedOriginRef.current === 'builder') {
        return
      }

      const draft = repo.loadLocalDraft()
      const opened = draft
        ? await db.openSnapshot(draft.snapshot, draft.actionLog)
        : await db.openTemplate('starter_keep')
      if (cancelled) return
      loadedOriginRef.current = 'builder'
      setPublishedWorld(null)
      setGuestLanterns([])
      scene.syncGuestLanterns([], false)
      scene.setChampionCrown(null)
      setSnapshot(opened.snapshot)
      setActionLog(opened.actionLog)
      setCanUndo(opened.canUndo)
      setCanRedo(opened.canRedo)
      scene.applySnapshot(opened.snapshot, { animate: false })
      scene.resetCamera(0.8)

      // Apply any shop equip queued while navigating into /build (after player's own builder draft is loaded)
      if (route.kind === 'build' && pendingEquipRef.current) {
        const queued = pendingEquipRef.current
        pendingEquipRef.current = null
        if (queued.category === 'decoration') {
          const cat = findCatalogItem('decoration', queued.kind)
          if (cat) {
            setActivePlaceItem(cat)
            setPlaceColor(cat.defaultColor)
            setPlaceScale(cat.defaultScale)
            setIsMoving(false)
            scene.startPlacement(cat, { color: cat.defaultColor, scale: cat.defaultScale })
            notify(tRef.current('toast.equipDecoration', { name: cosmeticName(queued, langRef.current) }))
          }
        } else if (queued.category === 'weather') {
          const res = await db.uiMutation(
            "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', ?);",
            [queued.kind],
            tRef.current('log.weather', { name: queued.kind }),
          )
          if (!cancelled && res.ok) {
            setSnapshot(res.snapshot)
            setActionLog(res.actionLog)
            setCanUndo(res.canUndo)
            setCanRedo(res.canRedo)
            setLastSqlTick(res.sqlText)
            scene.applySnapshot(res.snapshot, { animate: true })
            repo.saveLocalDraft(res.snapshot, res.actionLog)
            notify(tRef.current('toast.weatherSet', { name: cosmeticName(queued, langRef.current) }))
            void fireTriggerRef.current('on_weather_change', { weather: queued.kind as WeatherPreset }, { snapshotOverride: res.snapshot })
          }
        } else if (queued.category === 'biome') {
          const res = await db.uiMutation(
            "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('biome', ?);",
            [queued.kind],
            `Biome: ${queued.label}`,
          )
          if (!cancelled && res.ok) {
            setSnapshot(res.snapshot)
            setActionLog(res.actionLog)
            setCanUndo(res.canUndo)
            setCanRedo(res.canRedo)
            setLastSqlTick(res.sqlText)
            scene.applySnapshot(res.snapshot, { animate: true })
            repo.saveLocalDraft(res.snapshot, res.actionLog)
            notify(
              langRef.current === 'th'
                ? `เปลี่ยนภูมิประเทศเป็น ${cosmeticName(queued, langRef.current)} แล้ว`
                : `Island biome set to ${cosmeticName(queued, langRef.current)}`,
            )
          }
        }
      }
    }

    loadForRoute().catch((err) => {
      if (!cancelled) notify(err instanceof Error ? err.message : String(err), true)
    })

    return () => {
      cancelled = true
      duelSeqRef.current++
    }
  }, [
    ready,
    sessionReady,
    route,
    blitzRunNonce,
    repo,
    notify,
    refreshSharedSkyData,
    refreshSocialSkyData,
    refreshChallengesData,
    loadNextDuel,
  ])

  // Sync Shared Sky 3D bridges & guild halos whenever social state or guild filter updates
  useEffect(() => {
    if (isSkyMode) {
      sceneRef.current?.syncSharedSkySocial(skyBridges, skyGuilds, activeGuildFilter)
    }
  }, [isSkyMode, skyBridges, skyGuilds, activeGuildFilter])

  // Sync 3D Sky Blitz opponent islands, tour camera focus, final 10s ticks & match reward
  useEffect(() => {
    if (!isBlitzMode || !blitzState) return
    sceneRef.current?.syncBlitzPlayers(blitzState.players, blitzSelfIdRef.current)

    // Advance server-authoritative Blitz phase sequentially when host transitions into touring
    if (blitzState.phase !== blitzLastPhaseRef.current) {
      blitzLastPhaseRef.current = blitzState.phase
      const isHost = blitzRef.current?.getSelfPlayer()?.isHost ?? false
      const matchId = serverBlitzMatchIdRef.current
      if (blitzState.phase === 'touring' && isHost && matchId) {
        const run = () => repo.advanceServerBlitzPhase?.(matchId, 'touring').catch(() => {}) ?? Promise.resolve()
        blitzRpcChainRef.current = blitzRpcChainRef.current.then(run, run)
      }
    }

    if (blitzState.phase === 'building' && blitzState.remainingSec <= 10 && blitzState.remainingSec > 0) {
      const tickKey = `${blitzState.phase}:${blitzState.remainingSec}`
      if (blitzLastTickSecRef.current !== tickKey) {
        blitzLastTickSecRef.current = tickKey
        audioRef.current?.playBlitzTick(blitzState.remainingSec <= 3)
      }
    }
    if (blitzState.phase === 'touring') {
      const tourKey = `${blitzState.phase}:${blitzState.tourIndex}`
      if (blitzLastTourKeyRef.current !== tourKey) {
        blitzLastTourKeyRef.current = tourKey
        sceneRef.current?.cancelPlacement(false)
        setWandOpen(false)
        const target = blitzState.players[blitzState.tourIndex]
        if (target) {
          sceneRef.current?.focusBlitzPlayer(target.id, blitzSelfIdRef.current)
        }
      }
    } else {
      blitzLastTourKeyRef.current = ''
    }
    if (blitzState.phase === 'results' && !blitzState.rewardClaimed && !blitzRewardClaimingRef.current && blitzRef.current) {
      blitzRewardClaimingRef.current = true
      audioRef.current?.playFanfare()
      const activeCtrl = blitzRef.current
      const ranked = activeCtrl.getRankedPlayers()
      const myIdx = ranked.findIndex((p) => p.id === blitzSelfIdRef.current)
      const placement = myIdx >= 0 ? myIdx + 1 : ranked.length
      const isHost = activeCtrl.getSelfPlayer()?.isHost ?? false
      const matchId = serverBlitzMatchIdRef.current
      void (async () => {
        if (matchId && isHost) {
          // Wait for queued building -> touring phase transitions before finalizing on server
          await blitzRpcChainRef.current
          if (blitzRef.current !== activeCtrl) return
          await repo.finalizeServerBlitzMatch?.(matchId).catch(() => {})
        }
        let awarded = 0
        const maxAttempts = matchId && !isHost ? 4 : 1
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (blitzRef.current !== activeCtrl) return
          try {
            const res = await repo.awardBlitzReward(placement, ranked.length, matchId ?? undefined)
            awarded = res.stardustAwarded
            break
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            if (attempt + 1 < maxAttempts && /not finalized|in progress|touring|building/i.test(msg)) {
              await new Promise((r) => setTimeout(r, 600))
              continue
            }
            throw err
          }
        }
        if (blitzRef.current !== activeCtrl) return
        activeCtrl.markRewardClaimed(awarded)
        const fresh = await repo.getSession()
        if (fresh) setSession(fresh)
      })().catch(() => {
        blitzRewardClaimingRef.current = false
      })
    }
  }, [isBlitzMode, blitzState, repo])

  // Refresh challenges & moderation reports whenever Arena or Admin modal opens
  useEffect(() => {
    let cancelled = false
    if (arenaOpen || adminOpen) {
      refreshChallengesData().catch(() => {})
    }
    if (adminOpen) {
      const loadWorlds = repo.listAllWorldsForAdmin ? repo.listAllWorldsForAdmin() : repo.listPublicWorlds('elo')
      loadWorlds.then((ws) => {
        if (!cancelled) setAdminWorlds(ws)
      }).catch(() => {})
      repo.listContentReports().then((reps) => {
        if (!cancelled) setAdminReports(reps)
      }).catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [arenaOpen, adminOpen, refreshChallengesData, repo])

  // Refresh Top-Up packages when Shop opens
  useEffect(() => {
    if (!shopOpen) return
    let cancelled = false
    setTopUpLoading(true)
    repo
      .listTopUpPackages()
      .then((pkgs) => {
        if (!cancelled) setTopUpPackages(pkgs)
      })
      .catch((err) => {
        if (!cancelled) {
          setTopUpPackages([])
          notify(friendlyError(err, tRef.current), true)
        }
      })
      .finally(() => {
        if (!cancelled) setTopUpLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [shopOpen, repo, notify])

  // Refresh Active Season & Progress on session load or when Season Pass modal opens
  useEffect(() => {
    let cancelled = false
    repo
      .getActiveSeason()
      .then((res) => {
        if (!cancelled && res) setSeasonData(res)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [seasonOpen, session?.userId, repo])

  // Keep CSS layout aware of whether the right-side Build Drawer is expanded
  useEffect(() => {
    const open = canEditIsland && buildDrawerOpen && !hudHidden
    document.documentElement.dataset.buildDrawer = open ? 'open' : 'closed'
    return () => {
      delete document.documentElement.dataset.buildDrawer
    }
  }, [canEditIsland, buildDrawerOpen, hudHidden])

  // Ensure HUD restores cleanly on route navigation
  useEffect(() => {
    setHudHidden(false)
  }, [route])

  // Refresh Creator Blueprints when Marketplace modal opens
  useEffect(() => {
    if (!marketOpen) return
    let cancelled = false
    repo
      .listBlueprints()
      .then((bps) => {
        if (!cancelled) setBlueprints(bps)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [marketOpen, repo])

  // Shift camera slightly when Rune drawer is open
  useEffect(() => {
    sceneRef.current?.setDrawerOffset(runeOpen)
  }, [runeOpen])

  // Fetch Explore Gallery whenever opened or sort changes (lightweight summary RPC when available)
  useEffect(() => {
    if (!exploreOpen) return
    let cancelled = false
    setExploreLoading(true)
    const loader = repo.listPublicWorldSummaries
      ? repo.listPublicWorldSummaries(exploreSort, 48)
      : repo.listPublicWorlds(exploreSort)
    loader
      .then((ws) => {
        if (!cancelled) setExploreWorlds(ws)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setExploreLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [exploreOpen, exploreSort, repo])

  // Time-Lapse Playback loop
  useEffect(() => {
    if (!timeLapseOpen || !timeLapsePlaying) return
    if (timeLapseStep >= actionLog.length) {
      setTimeLapsePlaying(false)
      return
    }
    let cancelled = false
    const delayMs = Math.max(180, Math.round(950 / timeLapseSpeed))
    const timer = setTimeout(async () => {
      const nextStep = Math.min(actionLog.length, timeLapseStep + 1)
      const res = await dbRef.current?.replay(nextStep)
      if (!cancelled && res?.ok) {
        sceneRef.current?.applySnapshot(res.snapshot, { animate: true })
        setTimeLapseStep(nextStep)
      }
    }, delayMs)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [timeLapseOpen, timeLapsePlaying, timeLapseStep, timeLapseSpeed, actionLog.length])

  const startTimeLapse = async () => {
    if (actionLog.length === 0) {
      notify(t('tl.empty'))
      return
    }
    setTimeLapseOpen(true)
    setTimeLapseStep(0)
    const res = await dbRef.current?.replay(0)
    if (res?.ok) sceneRef.current?.applySnapshot(res.snapshot, { animate: false })
    setTimeLapsePlaying(true)
  }

  const exitTimeLapse = () => {
    setTimeLapseOpen(false)
    setTimeLapsePlaying(false)
    if (snapshot) sceneRef.current?.applySnapshot(snapshot, { animate: false })
  }

  const handleWeatherChange = async (preset: WeatherPreset, lockedKey?: string) => {
    if (lockedKey && !isVisitorMode && !isItemUnlocked(lockedKey, unlockedItems)) {
      notify(t('toast.weatherLocked'))
      setShopOpen(true)
      return
    }
    if (isVisitorMode) {
      sceneRef.current?.setWeather(preset)
      const nextSnap = snapshot ? { ...snapshot, meta: { ...snapshot.meta, weather: preset } } : snapshot
      setSnapshot(nextSnap)
      if (nextSnap) void fireLivingTriggers('on_weather_change', { weather: preset }, { snapshotOverride: nextSnap })
      return
    }
    const res = await commitUiMutation(
      "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', ?);",
      [preset],
      t('log.weather', { name: weatherName(WEATHER_PRESETS[preset] ?? WEATHER_PRESETS.moonlit, lang) }),
    )
    if (res?.ok) {
      void fireLivingTriggers('on_weather_change', { weather: preset }, { snapshotOverride: res.snapshot })
    }
  }

  const handleTitleCommit = async (newTitle: string) => {
    const clean = newTitle.trim()
    if (!clean || !snapshot || clean === snapshot.meta.title || !isBuilderMode) return
    await commitUiMutation(
      "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('title', ?);",
      [clean],
      t('log.title', { name: clean }),
    )
  }

  const handleSelectCatalogItem = (item: CatalogItem) => {
    setSelection(null)
    setSelectedGuestLantern(null)
    setSelectedSkyNode(null)
    setActivePlaceItem(item)
    setPlaceColor(item.defaultColor)
    setPlaceScale(item.defaultScale)
    setIsMoving(false)
    sceneRef.current?.startPlacement(item, { color: item.defaultColor, scale: item.defaultScale })
  }

  const handleEquipShopItem = (item: CosmeticItem) => {
    // Queue equip whenever not directly in /build (including /shop, /visit, /sky, /duel, /blitz, /)
    // so /build loads the player's own draft first before applying the decoration, weather, or biome.
    const leavingOtherMode = route.kind !== 'build'
    if (leavingOtherMode) {
      if (item.category === 'roof') {
        notify(t('toast.equipRoof', { name: cosmeticName(item, lang) }))
      } else {
        pendingEquipRef.current = item
      }
      navigateTo('/build')
      return
    }
    if (item.category === 'weather') {
      void handleWeatherChange(item.kind as WeatherPreset)
      notify(t('toast.weatherSet', { name: cosmeticName(item, lang) }))
    } else if (item.category === 'biome') {
      void commitUiMutation(
        "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('biome', ?);",
        [item.kind],
        `Biome: ${item.label}`,
      ).then((res) => {
        if (res?.ok) {
          notify(lang === 'th' ? `เปลี่ยนภูมิประเทศเป็น ${cosmeticName(item, lang)} แล้ว` : `Island biome set to ${cosmeticName(item, lang)}`)
        }
      })
    } else if (item.category === 'decoration') {
      const cat = findCatalogItem('decoration', item.kind)
      if (cat) {
        handleSelectCatalogItem(cat)
        notify(t('toast.equipDecoration', { name: cosmeticName(item, lang) }))
      }
    } else if (item.category === 'roof') {
      notify(t('toast.equipRoof', { name: cosmeticName(item, lang) }))
    }
  }

  const handleStartMove = (sel: EntitySelection) => {
    if (!snapshot) return
    if (sel.table === 'buildings') {
      const b = snapshot.buildings.find((x) => x.id === sel.id)
      if (!b) return
      const cat = findCatalogItem('building', b.type) ?? findCatalogItem('building', 'cottage')!
      setActivePlaceItem(cat)
      setPlaceColor(b.roof_color)
      setPlaceScale(b.scale)
      setIsMoving(true)
      setSelection(null)
      sceneRef.current?.startPlacement(cat, {
        color: b.roof_color,
        rotY: b.rot_y,
        scale: b.scale,
        movingEntity: sel,
      })
    } else if (sel.table === 'decorations') {
      const d = snapshot.decorations.find((x) => x.id === sel.id)
      if (!d) return
      const cat = findCatalogItem('decoration', d.kind) ?? findCatalogItem('decoration', 'sakura_tree')!
      setActivePlaceItem(cat)
      setPlaceColor(d.color)
      setPlaceScale(d.scale)
      setIsMoving(true)
      setSelection(null)
      sceneRef.current?.startPlacement(cat, {
        color: d.color,
        rotY: d.rot_y,
        scale: d.scale,
        movingEntity: sel,
      })
    }
  }

  const handleExecuteMagicSpell = async (spell: MagicSpellResult): Promise<boolean> => {
    const db = dbRef.current
    const scene = sceneRef.current
    if (!db || !scene || !spell.ok || !spell.sql) return false
    const res = await db.runSql(spell.sql, undefined, {
      source: 'wand',
      summary: spell.summary,
      unlockedItems,
    })
    if (!res.ok) {
      notify(res.run.error ? friendlyError(res.run.error, t) : t('toast.spellFailed'), true)
      return false
    }
    setSnapshot(res.snapshot)
    setActionLog(res.actionLog)
    setCanUndo(res.canUndo)
    setCanRedo(res.canRedo)
    setLastSqlTick(spell.summary)
    scene.applySnapshot(res.snapshot, { animate: true })
    audioRef.current?.playSpellCast()
    if (blitzRef.current) {
      blitzRef.current.updateSelfSnapshot(res.snapshot, true)
    } else if (isBuilderMode) {
      repo.saveLocalDraft(res.snapshot, res.actionLog)
    }
    notify(t('toast.spellCast', { text: spell.explanation, n: spell.statementsCount }))
    return true
  }

  const handleRunSql = async (sql: string) => {
    const db = dbRef.current
    const scene = sceneRef.current
    if (!db || !scene) return
    setSqlRunning(true)
    setSqlErr(false)
    scene.clearSqlViz()
    try {
      const plan = planQuery(sql)
      const companion = 'companion' in plan ? plan.companion : undefined
      const res = await db.runSql(sql, companion, { unlockedItems })
      setSnapshot(res.snapshot)
      setActionLog(res.actionLog)
      setCanUndo(res.canUndo)
      setCanRedo(res.canRedo)
      scene.applySnapshot(res.snapshot, { animate: true })
      if (blitzRef.current) blitzRef.current.updateSelfSnapshot(res.snapshot, true)
      else if (isBuilderMode) repo.saveLocalDraft(res.snapshot, res.actionLog)

      if (!res.ok) {
        setSqlErr(true)
        setSqlStatus(t('sql.error', { msg: res.run.error ? friendlyError(res.run.error, t) : '' }))
        setLastSqlResult(null)
        return
      }
      const main = res.run.results.filter((r) => r.columns.length > 0).at(-1) ?? null
      setLastSqlResult(main)
      const changes = res.run.results.reduce((acc, r) => acc + (r.changes ?? 0), 0)
      if (plan.kind === 'mutation' || changes > 0) {
        setSqlStatus(t('sql.changed', { n: changes, ms: res.run.ms.toFixed(1) }))
        setLastSqlTick(sql.trim().replace(/\s+/g, ' '))
      } else {
        scene.visualizeSqlPlan(plan, main?.rows ?? [], res.companion)
        setSqlStatus(t('sql.rows', { n: main?.rows.length ?? 0, ms: res.run.ms.toFixed(1) }))
      }
    } catch (err) {
      setSqlErr(true)
      setSqlStatus(err instanceof Error ? err.message : String(err))
    } finally {
      setSqlRunning(false)
    }
  }

  const handleRefreshSchema = useCallback(async () => {
    const res = await dbRef.current?.schema()
    if (res?.ok) setSchemaTables(res.tables)
  }, [])

  const handleUndo = async () => {
    const res = await dbRef.current?.undo()
    if (!res?.ok) return
    setSnapshot(res.snapshot)
    setActionLog(res.actionLog)
    setCanUndo(res.canUndo)
    setCanRedo(res.canRedo)
    sceneRef.current?.applySnapshot(res.snapshot, { animate: true })
    if (blitzRef.current) blitzRef.current.updateSelfSnapshot(res.snapshot, true)
    else if (!isVisitorMode) repo.saveLocalDraft(res.snapshot, res.actionLog)
    if (res.undone) notify(t('toast.undone', { what: res.undone }))
  }

  const handleRedo = async () => {
    const res = await dbRef.current?.redo(unlockedItems)
    if (!res?.ok) {
      if (res?.error) notify(friendlyError(res.error, t), true)
      return
    }
    setSnapshot(res.snapshot)
    setActionLog(res.actionLog)
    setCanUndo(res.canUndo)
    setCanRedo(res.canRedo)
    sceneRef.current?.applySnapshot(res.snapshot, { animate: true })
    if (blitzRef.current) blitzRef.current.updateSelfSnapshot(res.snapshot, true)
    else if (!isVisitorMode) repo.saveLocalDraft(res.snapshot, res.actionLog)
    if (res.redone) notify(t('toast.redone', { what: res.redone }))
  }

  const handlePickTemplate = async (templateId: TemplateId) => {
    const db = dbRef.current
    const scene = sceneRef.current
    if (!db || !scene) return
    const opened = await db.openTemplate(templateId)
    setSnapshot(opened.snapshot)
    setActionLog(opened.actionLog)
    setCanUndo(false)
    setCanRedo(false)
    setPublishedWorld(null)
    setGuestLanterns([])
    scene.syncGuestLanterns([], false)
    scene.setChampionCrown(null)
    scene.applySnapshot(opened.snapshot, { animate: true })
    scene.resetCamera()
    repo.saveLocalDraft(opened.snapshot, opened.actionLog)
    notify(t('toast.newWorld'))
  }

  const handleExportSql = () => {
    if (!snapshot) return
    const text = exportSqlScroll(snapshot)
    const blob = new Blob([text], { type: 'text/sql;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${sanitizeSlug(snapshot.meta.title) || 'castle'}.sql`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    notify(t('toast.exportSql'))
  }

  const handleExportDb = async () => {
    try {
      const bytes = await dbRef.current?.exportBytes()
      if (!bytes || !snapshot) return
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      const blob = new Blob([copy], { type: 'application/vnd.sqlite3' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${sanitizeSlug(snapshot.meta.title) || 'castle'}.db`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      notify(t('toast.exportDb'))
    } catch (err) {
      notify(friendlyError(err, t), true)
    }
  }

  const handleCapturePostcard = useCallback((aspect: '9:16' | '16:9') => {
    const snap = snapshotRef.current
    const pub = publishedWorldRef.current
    const sess = sessionRef.current
    const curStats = snap ? computeWorldStats(snap) : { maxAltitude: 1200 }
    if (!sceneRef.current) return ''
    return sceneRef.current.capturePostcard({
      aspect,
      title: snap?.meta.title ?? 'Castle Above Clouds',
      author: pub?.owner_username ?? sess?.profile.username ?? 'sky_architect',
      weather: snap?.meta.weather ?? 'moonlit',
      altitude: curStats.maxAltitude,
      shareUrl: pub ? `${window.location.origin}/visit/${pub.slug}` : undefined,
    })
  }, [])

  const handleRecordReel = useCallback((onProgress: (ratio: number) => void) => {
    if (!sceneRef.current) return Promise.reject(new Error('Scene is not ready'))
    return sceneRef.current.recordAutoReel(8, onProgress)
  }, [])

  const handleLoadWalletHistory = useCallback(async () => {
    const [orders, ledger] = await Promise.all([repo.listTopUpOrders(), repo.listWalletLedger(50)])
    return { orders, ledger }
  }, [repo])

  const shellMode: ShellMode = isHomeHero
    ? 'home'
    : isVisitorMode
      ? 'visit'
      : isSkyMode
        ? 'sky'
        : isDuelMode
          ? 'duel'
          : isBlitzMode
            ? 'blitz'
            : 'build'

  const handleNavigate = (target: NavTarget) => {
    if (isEmbedMode) return
    if (target === 'arena') {
      setArenaOpen(true)
      return
    }
    setArenaOpen(false)
    navigateTo(`/${target}`)
  }

  const toggleMute = () => {
    const nextMuted = audioRef.current?.toggleMuted() ?? !audioMuted
    setAudioMuted(nextMuted)
    notify(nextMuted ? t('toast.soundOff') : t('toast.soundOn'))
  }

  const totalXp =
    seasonData.progress.xp + (session?.profile.unlocked_items.length ?? 0) * 45 + stats.buildings * 15 + stats.decorations * 8
  const architectLevel = Math.max(1, Math.floor(totalXp / 100) + 1)
  const levelProgressPct = totalXp % 100
  const hasClaimableSeason = seasonData.season.tiers.some(
    (tr) =>
      seasonData.progress.xp >= tr.xpRequired &&
      (!seasonData.progress.claimed_free_levels.includes(tr.level) ||
        (seasonData.progress.has_premium && !seasonData.progress.claimed_premium_levels.includes(tr.level))),
  )

  const dockTools = (
    <>
      <IconButton label={t('tool.undo')} icon={Undo2} disabled={!canUndo} onClick={handleUndo} className="royal-tool-btn" />
      <IconButton label={t('tool.redo')} icon={Redo2} disabled={!canRedo} onClick={handleRedo} className="royal-tool-btn" />
      <IconButton label={t('tool.wand')} icon={WandSparkles} pressed={wandOpen} onClick={() => setWandOpen((v) => !v)} className="royal-tool-btn" />
      {isBuilderMode ? (
        <>
          <IconButton
            label={t('tool.triggers')}
            icon={Workflow}
            pressed={triggersOpen}
            badge={snapshot?.triggers?.length || null}
            onClick={() => setTriggersOpen((v) => !v)}
            className="royal-tool-btn"
          />
          <IconButton label={t('tool.rune')} icon={ScrollText} pressed={runeOpen} onClick={() => setRuneOpen((v) => !v)} className="royal-tool-btn" />
          <IconButton label={t('tool.photo')} icon={Camera} onClick={() => setCaptureModalOpen(true)} className="royal-tool-btn" />
          <button
            type="button"
            className="btn btn--primary btn--sm royal-share-btn"
            aria-label={t('tool.share')}
            onClick={() => setAuthModalOpen(true)}
          >
            <Share2 size={15} aria-hidden="true" />
            <span>{t('tool.share')}</span>
          </button>
        </>
      ) : null}
    </>
  )

  // Clickjacking defense-in-depth: never render the interactive authenticated app inside an iframe
  if (isFramed && !isEmbedMode) {
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: '2rem',
          background: '#090d19',
          color: '#f5f2ea',
        }}
      >
        <div className="panel stack" style={{ maxWidth: '24rem', padding: '1.5rem' }}>
          <h1 className="card__title" style={{ margin: 0 }}>
            Castle Above Clouds
          </h1>
          <p className="card__text" style={{ margin: 0 }}>
            {lang === 'th'
              ? 'หน้านี้ไม่อนุญาตให้เปิดในกรอบ iframe เพื่อความปลอดภัยของบัญชีคุณ'
              : 'This page cannot be embedded in an iframe to protect your account.'}
          </p>
          <a href={window.location.href} target="_blank" rel="noopener noreferrer" className="btn btn--primary">
            {lang === 'th' ? 'เปิดในแท็บใหม่' : 'Open in new tab'}
          </a>
        </div>
      </main>
    )
  }

  return (
    <>
      <canvas ref={canvasRef} className="scene-canvas" aria-label={t('brand.name')} />
      <div ref={labelsRef} className="label-layer" aria-hidden="true" />

      {!isEmbedMode && !hudHidden && (
        <TopBar
          mode={shellMode}
          arenaOpen={arenaOpen}
          title={snapshot && (isBuilderMode || isVisitorMode) ? snapshot.meta.title : null}
          titleEditable={isBuilderMode}
          onTitleCommit={handleTitleCommit}
          weather={snapshot && (isBuilderMode || isVisitorMode) ? snapshot.meta.weather : null}
          weatherList={WEATHER_LIST}
          isWeatherLocked={(w) => Boolean(w.lockedKey && !isVisitorMode && !isItemUnlocked(w.lockedKey, unlockedItems))}
          onWeatherChange={(w) => void handleWeatherChange(w.id, w.lockedKey)}
          username={session?.profile.username ?? null}
          displayName={session?.profile.display_name ?? null}
          stardust={session ? session.profile.stardust : null}
          gems={session ? (session.profile.gems ?? 0) : null}
          aiCredits={session ? (session.profile.ai_credits ?? 0) : null}
          level={architectLevel}
          levelProgressPct={levelProgressPct}
          onNavigate={handleNavigate}
          onHome={() => navigateTo('/')}
          onOpenShop={() => {
            setShopInitialTab('cosmetics')
            setShopOpen(true)
          }}
          onOpenTopUp={() => {
            setShopInitialTab('topup')
            setShopOpen(true)
          }}
          onOpenPacks={() => {
            setShopInitialTab('packs')
            setShopOpen(true)
          }}
          onOpenAccount={() => setAuthModalOpen(true)}
          onOpenMenu={() => setMenuOpen(true)}
        />
      )}

      {!isEmbedMode && !isHomeHero && !hudHidden && (
        <LeftNavRail
          mode={shellMode}
          arenaOpen={arenaOpen}
          seasonOpen={seasonOpen}
          hasClaimableSeason={hasClaimableSeason}
          onNavigate={handleNavigate}
          onOpenSeasonPass={() => setSeasonOpen(true)}
        />
      )}

      {isEmbedMode && publishedWorld && (
        <a
          href={`/visit/${publishedWorld.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="panel"
          style={{
            position: 'fixed',
            bottom: '0.75rem',
            right: '0.75rem',
            zIndex: 20,
            padding: '0.35rem 0.7rem',
            fontSize: 'var(--fs-xs)',
            textDecoration: 'none',
            color: 'var(--ink-1)',
          }}
        >
          {publishedWorld.title} · Castle Above Clouds
        </a>
      )}

      {isHomeHero && <HomeMenu onNavigate={handleNavigate} />}

      {/* Shared Sky (/sky) */}
      {isSkyMode && !hudHidden && (
        <SharedSkyHud
          nodes={skyNodes}
          selectedNode={selectedSkyNode}
          myUsername={session?.profile.username}
          bridges={skyBridges}
          guilds={skyGuilds}
          activeGuildFilter={activeGuildFilter}
          onSelectNode={setSelectedSkyNode}
          onFocusNode={(wid) => sceneRef.current?.focusSkyNode(wid)}
          onFocusCrownRing={() => sceneRef.current?.focusCrownRing()}
          onFocusAllSky={() => sceneRef.current?.focusAllSky()}
          onVisitWorld={(slug) => navigateTo(`/visit/${slug}`)}
          onOpenSocialModal={(tab, targetWorldId) => {
            void refreshSocialSkyData()
            setSocialModal({ open: true, tab, targetWorldId: targetWorldId ?? null })
          }}
          onClearGuildFilter={() => setActiveGuildFilter(null)}
          onEnterDuel={() => navigateTo('/duel')}
          onReturnBuild={() => navigateTo('/build')}
        />
      )}

      <Suspense fallback={null}>
      {/* Sky Blitz (/blitz) */}
      {isBlitzMode && blitzState && !hudHidden && (
        <BlitzOverlay
          state={blitzState}
          selfId={blitzSelfIdRef.current}
          rankedPlayers={blitzRef.current?.getRankedPlayers() ?? blitzState.players}
          onJoinRoomCode={(code) => navigateTo(`/blitz/${code}`)}
          onUpdateConfig={(cfg) => {
            blitzRef.current?.setConfig(cfg)
            if (cfg.theme && sceneRef.current) {
              sceneRef.current.setWeather(cfg.theme.recommendedWeather)
              audioRef.current?.setWeather(cfg.theme.recommendedWeather)
            }
          }}
          onStartMatch={() => {
            blitzRewardClaimingRef.current = false
            blitzRef.current?.startMatch()
            const matchId = serverBlitzMatchIdRef.current
            if (matchId) {
              const run = () => repo.advanceServerBlitzPhase?.(matchId, 'building').catch(() => {}) ?? Promise.resolve()
              blitzRpcChainRef.current = blitzRpcChainRef.current.then(run, run)
            }
            audioRef.current?.playFanfare()
            notify(t('toast.blitzStart', { theme: blitzThemeTitle(blitzState.theme, lang) }))
          }}
          onFinishBuildingNow={() => blitzRef.current?.finishBuildingNow()}
          onAdvanceTour={() => blitzRef.current?.advanceTourStep()}
          onCastVote={(targetId, stars) => {
            const ok = blitzRef.current?.castVote(targetId, stars)
            if (ok) {
              const target = blitzState.players.find((p) => p.id === targetId)
              if (serverBlitzMatchIdRef.current && target && !target.isBot) {
                void repo.submitServerBlitzVote?.(serverBlitzMatchIdRef.current, targetId, stars).catch(() => {})
              }
              audioRef.current?.playLantern()
              notify(t('toast.voted', { n: stars }))
            }
          }}
          onSendEmote={(icon) => {
            blitzRef.current?.sendEmote(icon)
            audioRef.current?.playTriggerFire()
          }}
          onSaveCastle={async () => {
            if (!snapshot) return
            try {
              repo.saveLocalDraft(snapshot, actionLog)
              if (session) {
                const thumb = sceneRef.current?.captureThumbnail() ?? null
                const autoSlug = sanitizeSlug(`blitz-${blitzState.roomCode}-${Date.now().toString(36)}`)
                await repo.saveWorld({
                  slug: autoSlug,
                  title: `${blitzState.theme.title} (${blitzState.roomCode})`.slice(0, 60),
                  snapshot,
                  actionLog,
                  thumbnailDataUrl: thumb,
                  isPublic: true,
                })
              }
              notify(t('toast.blitzSaved'))
            } catch (err) {
              notify(friendlyError(err, t), true)
            }
          }}
          onPlayAgain={() => setBlitzRunNonce((n) => n + 1)}
          onLeaveBlitz={() => navigateTo('/build')}
        />
      )}

      {/* Blind duel (/duel) */}
      {isDuelMode && !hudHidden && (
        <CloudDuelOverlay
          matchup={duelMatchup}
          loading={duelLoading}
          activeSide={duelSide}
          voting={duelVoting}
          result={duelResult}
          signedIn={Boolean(session)}
          onFocusSide={(side) => {
            setDuelSide(side)
            sceneRef.current?.focusDuelSide(side)
          }}
          onVote={async (winnerSide) => {
            if (!duelMatchup) return
            const voteSeq = duelSeqRef.current
            setDuelVoting(true)
            try {
              const win = winnerSide === 'A' ? duelMatchup.entryA : duelMatchup.entryB
              const lose = winnerSide === 'A' ? duelMatchup.entryB : duelMatchup.entryA
              const res = await repo.castDuelVote(duelMatchup.challenge.id, win.id, lose.id)
              if (duelSeqRef.current !== voteSeq || routeRef.current.kind !== 'duel') return
              setDuelResult(res)
              const labelA =
                winnerSide === 'A'
                  ? `${res.winnerTitle} (@${res.winnerUsername})`
                  : `${res.loserTitle} (@${res.loserUsername})`
              const labelB =
                winnerSide === 'A'
                  ? `${res.loserTitle} (@${res.loserUsername})`
                  : `${res.winnerTitle} (@${res.winnerUsername})`
              sceneRef.current?.updateDuelLabels(labelA, labelB)
              sceneRef.current?.focusDuelSide('both', 1.2)
              setDuelSide('both')
              const fresh = await repo.getSession()
              if (fresh) setSession(fresh)
            } catch (err) {
              if (duelSeqRef.current !== voteSeq || routeRef.current.kind !== 'duel') return
              const key = friendlyErrorKey(err)
              notify(friendlyError(err, t), key !== 'err.alreadyJudged')
              // The server allows one vote per pair per day: move on instead of a dead end
              if (key === 'err.alreadyJudged') void loadNextDuel()
            } finally {
              if (duelSeqRef.current === voteSeq) setDuelVoting(false)
            }
          }}
          onNext={() => loadNextDuel()}
          onExit={() => navigateTo('/sky')}
          onOpenShop={() => setShopOpen(true)}
        />
      )}

      {/* Distant crown champion clicked on the horizon while building */}
      {isBuilderMode && selectedSkyNode && (
        <CrownHorizonPopup
          node={selectedSkyNode}
          onClose={() => setSelectedSkyNode(null)}
          onVisit={(slug) => navigateTo(`/visit/${slug}`)}
          onOpenSharedSky={() => navigateTo('/sky')}
        />
      )}

      {!hudHidden && (isBuilderMode || isBlitzMode || (isVisitorMode && !isEmbedMode)) && (
        <CameraTools
          showTimeLapse={isBuilderMode}
          timeLapseOpen={timeLapseOpen}
          autoOrbit={autoOrbit}
          lampTags={lampTags}
          tools={canEditIsland ? dockTools : undefined}
          onTimeLapse={() => (timeLapseOpen ? exitTimeLapse() : startTimeLapse())}
          onZoomIn={() => sceneRef.current?.zoom(0.75)}
          onZoomOut={() => sceneRef.current?.zoom(1.32)}
          onReset={() => sceneRef.current?.resetCamera()}
          onToggleOrbit={() => {
            const next = !autoOrbit
            setAutoOrbit(next)
            sceneRef.current?.setAutoOrbit(next)
          }}
          onToggleTags={() => {
            const next = !lampTags
            setLampTags(next)
            sceneRef.current?.setLampTags(next)
          }}
        />
      )}

      <MagicWandBar
        open={wandOpen && canEditIsland}
        snapshot={snapshot}
        unlockedItems={unlockedItems}
        getAccessToken={repo.getAccessToken ? () => repo.getAccessToken!() : undefined}
        onClose={() => setWandOpen(false)}
        onExecuteSpell={handleExecuteMagicSpell}
        onOpenInRuneSql={(sql) => {
          setExternalRuneSql({ sql, seq: Date.now() })
          setRuneOpen(true)
        }}
      />

      <LivingTriggersDrawer
        open={triggersOpen && isBuilderMode}
        triggers={snapshot?.triggers ?? []}
        unlockedItems={unlockedItems}
        onClose={() => setTriggersOpen(false)}
        onCreateTrigger={async (input) => {
          const res = await commitUiMutation(
            'INSERT INTO world_triggers (name, event_type, condition_json, sql_action, enabled, cooldown_sec) VALUES (?, ?, ?, ?, 1, ?);',
            [input.name, input.event_type, input.condition_json, input.sql_action, input.cooldown_sec],
            t('log.addRule', { name: input.name }),
          )
          if (res?.ok) {
            audioRef.current?.playTriggerFire()
            notify(t('toast.ruleAdded', { name: input.name }))
          }
        }}
        onToggleTrigger={async (id, enabled) => {
          await commitUiMutation(
            'UPDATE world_triggers SET enabled = ? WHERE id = ?;',
            [enabled, id],
            enabled ? t('log.ruleOn', { id }) : t('log.ruleOff', { id }),
          )
        }}
        onDeleteTrigger={async (id) => {
          const res = await commitUiMutation('DELETE FROM world_triggers WHERE id = ?;', [id], t('log.ruleDelete', { id }))
          if (res?.ok) {
            audioRef.current?.playDelete()
            notify(t('toast.ruleRemoved'))
          }
        }}
        onTestFireTrigger={async (tr) => {
          await fireLivingTriggers(tr.event_type, {}, { singleTrigger: tr, ignoreCooldown: true, ignoreCondition: true })
        }}
      />

      <ArchitectRuneDrawer
        open={runeOpen && isBuilderMode}
        tickerEnabled={tickerEnabled}
        lastResult={lastSqlResult}
        statusText={sqlStatus}
        statusError={sqlErr}
        running={sqlRunning}
        tables={schemaTables}
        externalSql={externalRuneSql}
        onClose={() => setRuneOpen(false)}
        onRunSql={handleRunSql}
        onToggleTicker={() => setTickerEnabled((v) => !v)}
        onRefreshSchema={handleRefreshSchema}
        onExportSql={handleExportSql}
        onExportDb={handleExportDb}
        onClearViz={() => sceneRef.current?.clearSqlViz()}
      />

      {isBuilderMode && !hudHidden && !runeOpen && tickerEnabled && lastSqlTick && !timeLapseOpen && (
        <div className="sql-ticker" title={lastSqlTick}>
          <span className="sql-ticker__label">{t('ticker.label')}</span>
          <span className="sql-ticker__text">{lastSqlTick}</span>
        </div>
      )}

      {timeLapseOpen && (
        <div className="timelapse panel" role="region" aria-label={t('cam.timelapse')}>
          <IconButton
            label={timeLapsePlaying ? t('tl.pause') : t('tl.play')}
            icon={timeLapsePlaying ? Pause : Play}
            onClick={() => setTimeLapsePlaying((p) => !p)}
          />
          <input
            type="range"
            className="range grow"
            min={0}
            max={actionLog.length}
            value={timeLapseStep}
            aria-label={t('tl.slider')}
            aria-valuetext={`${timeLapseStep}/${actionLog.length}`}
            onChange={async (e) => {
              const step = Number(e.target.value)
              setTimeLapsePlaying(false)
              setTimeLapseStep(step)
              const res = await dbRef.current?.replay(step)
              if (res?.ok) sceneRef.current?.applySnapshot(res.snapshot, { animate: false })
            }}
          />
          <span className="num muted">
            {timeLapseStep}/{actionLog.length}
          </span>
          <button
            type="button"
            className="btn btn--sm"
            aria-label={t('tl.speed', { n: timeLapseSpeed })}
            onClick={() => setTimeLapseSpeed((s) => (s === 1 ? 2 : s === 2 ? 5 : 1))}
          >
            <span className="num">{timeLapseSpeed}×</span>
          </button>
          <IconButton label={t('tl.close')} icon={X} ghost onClick={exitTimeLapse} />
        </div>
      )}

      {!hudHidden && (canEditIsland || isVisitorMode) && (
        <InspectorPopover
          selection={selection}
          guestLantern={selectedGuestLantern}
          snapshot={snapshot}
          readOnly={isVisitorMode}
          canDeleteGuestLantern={isOwnerOfPublished}
          unlockedItems={unlockedItems}
          onOpenShop={() => setShopOpen(true)}
          onClose={() => {
            setSelection(null)
            setSelectedGuestLantern(null)
            sceneRef.current?.setSelection(null)
          }}
          onStartMove={handleStartMove}
          onRotateEntity={async (sel, delta) => {
            if (!snapshot) return
            if (sel.table === 'buildings') {
              const b = snapshot.buildings.find((x) => x.id === sel.id)
              if (b) {
                await commitUiMutation(
                  'UPDATE buildings SET rot_y = ? WHERE id = ?;',
                  [+((b.rot_y + delta) % (Math.PI * 2)).toFixed(3), b.id],
                  t('log.rotateBuilding', { name: b.name }),
                )
              }
            } else if (sel.table === 'decorations') {
              const d = snapshot.decorations.find((x) => x.id === sel.id)
              if (d) {
                await commitUiMutation(
                  'UPDATE decorations SET rot_y = ? WHERE id = ?;',
                  [+((d.rot_y + delta) % (Math.PI * 2)).toFixed(3), d.id],
                  t('log.rotateDecoration', { id: d.id }),
                )
              }
            }
          }}
          onChangeBuildingRoof={(id, color) =>
            commitUiMutation('UPDATE buildings SET roof_color = ? WHERE id = ?;', [color, id], t('log.roof', { color: colorLabel(color) }))
          }
          onToggleBuildingOccupied={(id, occ) =>
            commitUiMutation('UPDATE buildings SET occupied = ? WHERE id = ?;', [occ, id], occ ? t('log.windowsOn') : t('log.windowsOff'))
          }
          onRenameBuilding={(id, name) =>
            commitUiMutation('UPDATE buildings SET name = ? WHERE id = ?;', [name, id], t('log.renameBuilding', { name }))
          }
          onAddResident={(buildingId, name, occupation) =>
            commitUiMutation(
              'INSERT INTO residents (building_id, name, occupation, age) VALUES (?, ?, ?, ?);',
              [buildingId, name, occupation || 'villager', 28],
              t('log.addResident', { name }),
            )
          }
          onAddBuildingLantern={(buildingId, color) =>
            commitUiMutation(
              'INSERT INTO lanterns (building_id, island_id, brightness, active, color) VALUES (?, NULL, 0.85, 1, ?);',
              [buildingId, color],
              t('log.hangLantern', { id: buildingId }),
            )
          }
          onChangeDecorationColor={(id, color) =>
            commitUiMutation('UPDATE decorations SET color = ? WHERE id = ?;', [color, id], t('log.decorationColor', { color: colorLabel(color) }))
          }
          onChangeDecorationScale={(id, scale) =>
            commitUiMutation('UPDATE decorations SET scale = ? WHERE id = ?;', [scale, id], t('log.decorationScale', { id }))
          }
          onUpdateLantern={(id, patch) => {
            if (patch.color !== undefined) {
              commitUiMutation('UPDATE lanterns SET color = ? WHERE id = ?;', [patch.color, id], t('log.lanternColor', { color: colorLabel(patch.color) }))
            } else if (patch.brightness !== undefined) {
              commitUiMutation('UPDATE lanterns SET brightness = ? WHERE id = ?;', [patch.brightness, id], t('log.lanternBrightness'))
            } else if (patch.active !== undefined) {
              commitUiMutation('UPDATE lanterns SET active = ? WHERE id = ?;', [patch.active, id], patch.active ? t('log.lanternOn') : t('log.lanternOff'))
            }
          }}
          onUpdateIsland={(id, patch) => {
            if (patch.name !== undefined) {
              commitUiMutation('UPDATE islands SET name = ? WHERE id = ?;', [patch.name, id], t('log.islandName', { name: patch.name }))
            } else if (patch.altitude !== undefined) {
              commitUiMutation('UPDATE islands SET altitude = ? WHERE id = ?;', [patch.altitude, id], t('log.islandAltitude', { n: patch.altitude }))
            } else if (patch.radius !== undefined) {
              commitUiMutation('UPDATE islands SET radius = ? WHERE id = ?;', [patch.radius, id], t('log.islandSize'))
            }
          }}
          onDeleteEntity={async (sel) => {
            const res = await commitUiMutation(
              `DELETE FROM ${sel.table} WHERE id = ?;`,
              [sel.id],
              t('log.delete', { what: t(`log.what.${sel.table}` as TKey), id: sel.id }),
            )
            if (res?.ok) {
              audioRef.current?.playDelete()
              setSelection(null)
              sceneRef.current?.setSelection(null)
            }
          }}
          onDeleteGuestLantern={async (lanternId) => {
            if (!publishedWorld) return
            try {
              await repo.deleteGuestLantern(publishedWorld.id, lanternId)
              setGuestLanterns((prev) => {
                const next = prev.filter((g) => g.id !== lanternId)
                sceneRef.current?.syncGuestLanterns(next, false)
                return next
              })
              setSelectedGuestLantern(null)
              notify(t('toast.guestRemoved'))
            } catch (err) {
              notify(friendlyError(err, t), true)
            }
          }}
          onAddBuildingPin={(buildingId, label, url) => {
            void commitUiMutation(
              'INSERT INTO world_pins (building_id, label, url, icon) VALUES (?, ?, ?, ?);',
              [buildingId, label, url, 'link'],
              `Pin link: ${label}`,
            )
          }}
          onDeleteBuildingPin={(pinId) => {
            void commitUiMutation('DELETE FROM world_pins WHERE id = ?;', [pinId], `Remove pin #${pinId}`)
          }}
        />
      )}

      {canEditIsland && !hudHidden && (
        <BuildDock
          open={buildDrawerOpen}
          onToggleOpen={() => setBuildDrawerOpen((v) => !v)}
          stats={stats}
          activeItem={activePlaceItem}
          activeColor={placeColor}
          activeScale={placeScale}
          isMoving={isMoving}
          unlockedItems={unlockedItems}
          challengeMode={challengeBuildMode}
          onSelectItem={handleSelectCatalogItem}
          onChangeColor={(c) => {
            setPlaceColor(c)
            sceneRef.current?.setPlacementColor(c)
          }}
          onRotate={(delta) => sceneRef.current?.rotatePlacement(delta)}
          onChangeScale={(s) => {
            setPlaceScale(s)
            sceneRef.current?.setPlacementScale(s)
          }}
          onCancelPlacement={() => sceneRef.current?.cancelPlacement()}
          onOpenShop={() => setShopOpen(true)}
          onExitChallengeMode={() => setChallengeBuildMode(null)}
          onOpenArena={() => setArenaOpen(true)}
          onAddIsland={async () => {
            const idx = (snapshot?.islands.length ?? 0) + 1
            const name = `Sky Isle ${idx}`
            const res = await commitUiMutation(
              'INSERT INTO islands (name, altitude, district, radius, seed) VALUES (?, ?, ?, ?, ?);',
              [name, 1190 + (idx % 5) * 12, 'Outpost', 4.6, 100 + idx * 71],
              t('log.addIsland', { name }),
            )
            if (res?.ok) {
              if (res.lastInsertId) sceneRef.current?.focusEntity('islands', res.lastInsertId)
              notify(t('toast.islandAdded'))
            }
          }}
          onConnectRoute={async () => {
            if (!snapshot || snapshot.islands.length < 2) return
            const first = snapshot.islands[0].id
            const last = snapshot.islands[snapshot.islands.length - 1].id
            const res = await commitUiMutation(
              'INSERT INTO routes (from_island_id, to_island_id, route_type) VALUES (?, ?, ?);',
              [first, last, 'lantern path'],
              t('log.route', { a: first, b: last }),
            )
            if (res?.ok) notify(t('toast.routeAdded'))
          }}
        />
      )}

      {isVisitorMode && !isEmbedMode && !hudHidden && publishedWorld && (
        <VisitorBar
          world={publishedWorld}
          lanternCount={guestLanterns.length}
          canReplay={actionLog.length > 0}
          isOwner={isOwnerOfPublished}
          onRelease={() => setLanternModalOpen(true)}
          onReplay={startTimeLapse}
          onPhoto={() => setCaptureModalOpen(true)}
          onBackSky={() => navigateTo('/sky')}
          onEdit={() => navigateTo(`/build/${publishedWorld.slug}`)}
          onBuildOwn={() => navigateTo('/build')}
          onReport={() =>
            setReportTarget({
              type: 'world',
              id: publishedWorld.id,
              label: `${publishedWorld.title} (@${publishedWorld.owner_username})`,
            })
          }
        />
      )}

      {authModalOpen && (
        <AuthShareModal
          repoMode={repo.mode}
          session={session}
          currentTitle={snapshot?.meta.title ?? 'My Sky Castle'}
          currentWorld={publishedWorld}
          canPublish={isBuilderMode}
          onClose={() => setAuthModalOpen(false)}
          onGoogleLogin={async () => {
            const s = await repo.signInWithGoogle()
            if (s) {
              setSession(s)
              notify(t('toast.welcome', { name: s.profile.username }))
            }
          }}
          onEmailLogin={async (email, password) => {
            const s = await repo.signInWithEmail(email, password)
            setSession(s)
            notify(t('toast.signedIn', { name: s.profile.username }))
          }}
          onEmailSignUp={async (email, password, username, displayName) => {
            const s = await repo.signUpWithEmail(email, password, username, displayName)
            setSession(s)
            notify(t('toast.signedUp', { name: s.profile.username, n: s.profile.stardust ?? ECONOMY.startingStardust }))
          }}
          onSignOut={async () => {
            await repo.signOut()
            setSession(null)
            if (!isVisitorMode) setPublishedWorld(null)
            notify(t('toast.signedOut'))
          }}
          onPublish={async ({ title, slug, isPublic, giftMeta }) => {
            if (!snapshot) throw new Error(t('err.noWorld'))
            const thumb = sceneRef.current?.captureThumbnail() ?? null
            const ownedWorldId =
              publishedWorld && session && publishedWorld.owner_id === session.userId ? publishedWorld.id : undefined
            const saved = await repo
              .saveWorld({
                worldId: ownedWorldId,
                slug,
                title,
                snapshot: { ...snapshot, meta: { ...snapshot.meta, title } },
                actionLog,
                thumbnailDataUrl: thumb,
                isPublic,
                giftMeta,
              })
              .catch((err) => {
                throw new Error(friendlyError(err, t))
              })
            setPublishedWorld(saved)
            refreshSharedSkyData().catch(() => {})
            notify(t('toast.published'))
            return saved
          }}
          onOpenVisit={(slug) => navigateTo(`/visit/${slug}`)}
          onDeleteAccountData={async () => {
            await repo.deleteMyAccountData()
            setSession(null)
            setPublishedWorld(null)
            setAuthModalOpen(false)
            notify(lang === 'th' ? 'ลบข้อมูลบัญชีและเกาะทั้งหมดเรียบร้อยแล้ว' : 'Account data and islands erased.')
          }}
          onOpenLegal={() => setLegalModal({ open: true, tab: 'privacy' })}
        />
      )}

      {lanternModalOpen && (
        <GuestLanternModal
          worldTitle={publishedWorld?.title ?? ''}
          defaultName={session?.profile.display_name ?? ''}
          gemsBalance={session?.profile.gems ?? 0}
          signedIn={Boolean(session)}
          onClose={() => setLanternModalOpen(false)}
          onOpenTopUp={() => {
            setShopInitialTab('topup')
            setShopOpen(true)
          }}
          onSubmit={async (input) => {
            if (!publishedWorld) return
            const created = await repo.releaseGuestLantern(publishedWorld.id, input).catch((err) => {
              throw new Error(friendlyError(err, t))
            })
            const next = [created, ...guestLanterns]
            setGuestLanterns(next)
            sceneRef.current?.syncGuestLanterns(next, true)
            audioRef.current?.playLantern()
            if (input.tier && input.tier !== 'standard') {
              const fresh = await repo.getSession()
              if (fresh) setSession(fresh)
            }
            notify(t('toast.lanternReleased'))
            void fireLivingTriggers('on_guest_lantern')
          }}
        />
      )}

      {socialModal.open && (
        <GuildBridgeModal
          session={session}
          skyNodes={skyNodes}
          myWorlds={myWorlds}
          bridges={skyBridges}
          guilds={skyGuilds}
          activeGuildFilter={activeGuildFilter}
          initialTab={socialModal.tab}
          initialTargetWorldId={socialModal.targetWorldId}
          onClose={() => setSocialModal((s) => ({ ...s, open: false }))}
          onOpenAuth={() => {
            setSocialModal((s) => ({ ...s, open: false }))
            setAuthModalOpen(true)
          }}
          onRequestBridge={async (fromWorldId, toWorldId, bridgeType) => {
            await repo.requestSkyBridge(fromWorldId, toWorldId, bridgeType)
            await refreshSocialSkyData()
            audioRef.current?.playLantern()
            notify(t('toast.bridgeRequested'))
          }}
          onRespondBridge={async (bridgeId, accept) => {
            await repo.respondSkyBridge(bridgeId, accept)
            await refreshSocialSkyData()
            if (accept) audioRef.current?.playFanfare()
            notify(accept ? t('toast.bridgeAccepted') : t('toast.bridgeDeclined'))
          }}
          onRemoveBridge={async (bridgeId) => {
            await repo.removeSkyBridge(bridgeId)
            await refreshSocialSkyData()
            audioRef.current?.playDelete()
            notify(t('toast.bridgeRemoved'))
          }}
          onCreateGuild={async (input) => {
            const g = await repo.createSkyGuild(input)
            await refreshSocialSkyData()
            audioRef.current?.playFanfare()
            notify(t('toast.guildCreated', { name: g.name }))
          }}
          onJoinGuild={async (guildId, worldId) => {
            const g = await repo.joinSkyGuild(guildId, worldId)
            await refreshSocialSkyData()
            audioRef.current?.playLantern()
            notify(t('toast.guildJoined', { name: g.name }))
          }}
          onLeaveGuild={async (guildId, worldId) => {
            await repo.leaveSkyGuild(guildId, worldId)
            if (activeGuildFilter === guildId) setActiveGuildFilter(null)
            await refreshSocialSkyData()
            notify(t('toast.guildLeft'))
          }}
          onFilterGuild={setActiveGuildFilter}
          onFocusWorldOnSky={(wid) => sceneRef.current?.focusSkyNode(wid)}
        />
      )}

      {captureModalOpen && (
        <CaptureModal
          title={snapshot?.meta.title ?? 'Castle Above Clouds'}
          onClose={() => setCaptureModalOpen(false)}
          onCapturePostcard={handleCapturePostcard}
          onRecordReel={handleRecordReel}
        />
      )}

      {exploreOpen && (
        <ExploreModal
          worlds={exploreWorlds}
          loading={exploreLoading}
          sort={exploreSort}
          onChangeSort={setExploreSort}
          onClose={() => {
            setExploreOpen(false)
            if (route.kind === 'explore') navigateTo('/build')
          }}
          onVisitWorld={(slug) => navigateTo(`/visit/${slug}`)}
        />
      )}

      {templateOpen && <TemplateModal onClose={() => setTemplateOpen(false)} onPickTemplate={handlePickTemplate} />}

      {arenaOpen && (
        <ArenaModal
          challenges={challenges}
          activeChallenge={activeChallenge}
          entries={challengeEntries}
          currentSnapshot={canSubmitOrSellWorld ? snapshot : null}
          publishedWorld={canSubmitOrSellWorld ? publishedWorld : null}
          session={session}
          repoMode={repo.mode}
          onClose={() => {
            setArenaOpen(false)
            if (route.kind === 'arena') navigateTo('/build')
          }}
          onSubmitCurrentWorld={async (challengeId) => {
            if (!session) throw new Error(t('err.signInFirst'))
            if (!canSubmitOrSellWorld || !snapshot) {
              throw new Error(
                lang === 'th'
                  ? 'กรุณากลับไปที่เกาะของคุณในโหมดสร้าง (/build) ก่อนส่งเข้าประกวด'
                  : 'Please return to your own island in Build mode before entering the contest.',
              )
            }
            // Always persist the latest edited snapshot from Builder before submitting
            const thumb = sceneRef.current?.captureThumbnail() ?? null
            const ownedWorld = publishedWorld && publishedWorld.owner_id === session.userId ? publishedWorld : null
            const targetSlug =
              ownedWorld?.slug ||
              sanitizeSlug(`${snapshot.meta.title}-${session.profile.username}`) ||
              `sky-${Date.now().toString(36)}`
            const world = await repo
              .saveWorld({
                worldId: ownedWorld?.id,
                slug: targetSlug,
                title: snapshot.meta.title,
                snapshot,
                actionLog,
                thumbnailDataUrl: thumb,
                isPublic: true,
              })
              .catch((err) => {
                throw new Error(friendlyError(err, t))
              })
            setPublishedWorld(world)
            const { stardustAwarded } = await repo.submitChallengeEntry(challengeId, world.id).catch((err) => {
              throw new Error(friendlyError(err, t))
            })
            await refreshChallengesData()
            const fresh = await repo.getSession()
            if (fresh) setSession(fresh)
            notify(
              stardustAwarded > 0
                ? t('toast.contestSubmitted', { title: world.title, n: stardustAwarded })
                : t('toast.contestUpdated', { title: world.title }),
            )
          }}
          onBuildForChallenge={(ch) => {
            setChallengeBuildMode(ch)
            navigateTo('/build')
            notify(t('toast.contestMode', { title: challengeTitle(ch, lang) }))
          }}
          onEnterDuel={() => navigateTo('/duel')}
          onVisitWorld={(slug) => navigateTo(`/visit/${slug}`)}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

      {shopOpen && (
        <ShopModal
          session={session}
          repoMode={repo.mode}
          initialTab={shopInitialTab}
          topUpPackages={topUpPackages}
          topUpLoading={topUpLoading}
          onClose={() => {
            setShopOpen(false)
            setShopInitialTab('cosmetics')
            if (route.kind === 'shop') navigateTo('/build')
          }}
          onUnlock={async (itemKey) => {
            await repo.unlockCosmetic(itemKey).catch((err) => {
              throw new Error(friendlyError(err, t))
            })
            const fresh = await repo.getSession()
            if (fresh) setSession(fresh)
            notify(t('toast.unlocked'))
          }}
          onEquipItem={handleEquipShopItem}
          onEnterDuel={() => navigateTo('/duel')}
          onOpenAuth={() => setAuthModalOpen(true)}
          onCreateCheckout={async (packageId) => {
            const order = await repo.createTopUpCheckout(packageId).catch((err) => {
              throw new Error(friendlyError(err, t))
            })
            void repo.getSession().then(setSession).catch(() => {})
            if (order.status === 'paid') {
              audioRef.current?.playFanfare()
              notify(t('topup.success', { n: order.gems_credited || order.gems_expected }))
            } else {
              notify(t('topup.webhookPending'))
            }
            return order
          }}
          onBuyUtilityPack={async (packKey) => {
            await repo.purchaseUtilityPack(packKey).catch((err) => {
              throw new Error(friendlyError(err, t))
            })
            const fresh = await repo.getSession()
            if (fresh) setSession(fresh)
            audioRef.current?.playFanfare()
            notify(t('toast.unlocked'))
          }}
          onLoadWalletHistory={handleLoadWalletHistory}
          onRedeemPromoCode={async (code) => {
            const res = await repo.redeemPromoCode(code).catch((err) => {
              throw new Error(friendlyError(err, t))
            })
            const fresh = await repo.getSession()
            if (fresh) setSession(fresh)
            audioRef.current?.playFanfare()
            notify(res.message || t('toast.unlocked'))
            return res
          }}
          onOpenRefundPolicy={() => setLegalModal({ open: true, tab: 'refund' })}
        />
      )}

      {adminOpen && (
        <AdminPanelModal
          repoMode={repo.mode}
          session={session}
          challenges={challenges}
          worlds={adminWorlds}
          reports={adminReports}
          onClose={() => {
            setAdminOpen(false)
            if (route.kind === 'admin') navigateTo('/build')
          }}
          onToggleDevAdmin={
            repo.toggleDevAdmin
              ? async () => {
                  const updated = await repo.toggleDevAdmin!()
                  setSession(updated)
                  notify(updated?.profile.is_admin ? t('toast.adminOn') : t('toast.adminOff'))
                }
              : undefined
          }
          onCreateChallenge={async (input) => {
            const created = await repo.createChallenge(input)
            await refreshChallengesData()
            notify(t('toast.challengeCreated', { title: challengeTitle(created, lang) }))
          }}
          onUpdateStatus={async (id, status) => {
            await repo.updateChallengeStatus(id, status)
            await refreshChallengesData()
            notify(t('toast.challengeStatus', { status: t(`arena.status.${status}` as TKey) }))
          }}
          onFinalize={async (id) => {
            const { top3 } = await repo.finalizeChallenge(id)
            await refreshChallengesData()
            await refreshSharedSkyData()
            const fresh = await repo.getSession()
            if (fresh) setSession(fresh)
            notify(t('toast.challengeFinal', { title: top3[0]?.world.title ?? '—' }))
          }}
          onToggleWorldPublic={async (wid, nextPub) => {
            await repo.toggleWorldVisibility(wid, nextPub)
            const refreshed = repo.listAllWorldsForAdmin ? await repo.listAllWorldsForAdmin() : await repo.listPublicWorlds('elo')
            setAdminWorlds(refreshed)
            notify(nextPub ? t('toast.worldPublic') : t('toast.worldHidden'))
          }}
          onResolveReport={async (reportId, status) => {
            await repo.resolveContentReport(reportId, status)
            setAdminReports(await repo.listContentReports())
            notify(lang === 'th' ? 'อัปเดตสถานะรายงานเรียบร้อย' : 'Report updated')
          }}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

        {seasonOpen && (
          <SeasonPassModal
            session={session}
            season={seasonData.season}
            progress={seasonData.progress}
            onClose={() => {
              setSeasonOpen(false)
              if (route.kind === 'season') navigateTo('/build')
            }}
            onUnlockPass={async (seasonId) => {
              await repo.unlockSeasonPass(seasonId).catch((err) => {
                throw new Error(friendlyError(err, t))
              })
              const [fresh, nextSeason] = await Promise.all([repo.getSession(), repo.getActiveSeason()])
              if (fresh) setSession(fresh)
              if (nextSeason) setSeasonData(nextSeason)
              audioRef.current?.playFanfare()
              notify(lang === 'th' ? 'ปลดล็อก Sky Season Pass Premium แล้ว!' : 'Sky Season Pass Premium unlocked!')
            }}
            onClaimReward={async (seasonId, level, track) => {
              await repo.claimSeasonReward(seasonId, level, track).catch((err) => {
                throw new Error(friendlyError(err, t))
              })
              const [fresh, nextSeason] = await Promise.all([repo.getSession(), repo.getActiveSeason()])
              if (fresh) setSession(fresh)
              if (nextSeason) setSeasonData(nextSeason)
              audioRef.current?.playFanfare()
              notify(lang === 'th' ? `รับรางวัล Season Lv.${level} แล้ว` : `Claimed Season Lv.${level} reward`)
            }}
            onOpenTopUp={() => {
              setSeasonOpen(false)
              setShopInitialTab('topup')
              setShopOpen(true)
              if (route.kind === 'season') navigateTo('/shop')
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {marketOpen && (
          <MarketplaceModal
            session={session}
            blueprints={blueprints}
            currentSnapshot={canSubmitOrSellWorld ? snapshot : null}
            currentWorldId={canSubmitOrSellWorld ? (publishedWorld?.id ?? null) : null}
            canSell={!isVisitorMode && canSubmitOrSellWorld}
            onClose={() => {
              setMarketOpen(false)
              if (route.kind === 'market') navigateTo('/build')
            }}
            onPublishBlueprint={async (input) => {
              await repo.publishBlueprint(input).catch((err) => {
                throw new Error(friendlyError(err, t))
              })
              setBlueprints(await repo.listBlueprints())
              audioRef.current?.playFanfare()
              notify(lang === 'th' ? 'ลงขายแบบแปลนเกาะสำเร็จ!' : 'Blueprint listed in marketplace!')
            }}
            onPurchaseBlueprint={async (blueprintId, expectedPriceGems) => {
              const res = await repo.purchaseBlueprint(blueprintId, expectedPriceGems).catch((err) => {
                throw new Error(friendlyError(err, t))
              })
              setBlueprints((items) => items.map((item) => item.id === blueprintId ? res.blueprint : item))
              void repo.getSession().then(setSession).catch(() => {})
              audioRef.current?.playFanfare()
              notify(lang === 'th' ? `ซื้อแบบแปลน "${res.blueprint.title}" สำเร็จ!` : `Purchased "${res.blueprint.title}"!`)
              return res.blueprint
            }}
            onLoadBlueprint={async (bp) => {
              const db = dbRef.current
              const scene = sceneRef.current
              if (!db || !scene || !bp.snapshot) return
              const withCredit: WorldSnapshot = {
                ...bp.snapshot,
                replayBase: undefined,
                meta: {
                  ...bp.snapshot.meta,
                  attribution: `@${bp.creator_username}`,
                },
              }
              const opened = await db.openSnapshot(withCredit, [])
              loadedOriginRef.current = 'builder'
              setSnapshot(opened.snapshot)
              setActionLog(opened.actionLog)
              setCanUndo(false)
              setCanRedo(false)
              setPublishedWorld(null)
              scene.applySnapshot(opened.snapshot, { animate: true })
              scene.resetCamera()
              repo.saveLocalDraft(opened.snapshot, opened.actionLog)
              if (!isBuilderMode) navigateTo('/build')
              notify(
                lang === 'th'
                  ? `โหลดแบบแปลน "${bp.title}" โดย @${bp.creator_username} แล้ว`
                  : `Loaded "${bp.title}" by @${bp.creator_username}`,
              )
            }}
            onOpenTopUp={() => {
              setMarketOpen(false)
              setShopInitialTab('topup')
              setShopOpen(true)
              if (route.kind === 'market') navigateTo('/shop')
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {legalModal.open && (
          <LegalModal initialTab={legalModal.tab} onClose={() => setLegalModal((s) => ({ ...s, open: false }))} />
        )}

        {reportTarget && (
          <ReportContentModal
            targetType={reportTarget.type}
            targetId={reportTarget.id}
            targetLabel={reportTarget.label}
            onClose={() => setReportTarget(null)}
            onSubmit={async (reason) => {
              await repo.reportContent(reportTarget.type, reportTarget.id, reason).catch((err) => {
                throw new Error(friendlyError(err, t))
              })
              notify(lang === 'th' ? 'ส่งรายงานให้ผู้ดูแลตรวจสอบแล้ว ขอบคุณครับ' : 'Report submitted to moderators. Thank you.')
            }}
          />
        )}
      </Suspense>

      {menuOpen && (
        <GameMenu
          mode={shellMode}
          arenaOpen={arenaOpen}
          muted={audioMuted}
          isLocalMode={repo.mode === 'local'}
          canStartNewWorld={isBuilderMode}
          canOpenAdmin={Boolean(session?.profile.is_admin || repo.mode === 'local')}
          onClose={() => setMenuOpen(false)}
          onNavigate={handleNavigate}
          onToggleMute={toggleMute}
          onNewWorld={() => setTemplateOpen(true)}
          onExplore={() => setExploreOpen(true)}
          onSeasonPass={() => setSeasonOpen(true)}
          onMarketplace={() => setMarketOpen(true)}
          onAdmin={() => setAdminOpen(true)}
          onLegal={() => setLegalModal({ open: true, tab: 'privacy' })}
        />
      )}

      {!isEmbedMode && !isHomeHero && (
        <BottomRightBar
          mode={shellMode}
          buildDrawerOpen={buildDrawerOpen}
          hudHidden={hudHidden}
          onToggleBuildDrawer={canEditIsland ? () => setBuildDrawerOpen((v) => !v) : undefined}
          onJumpSky={() => navigateTo('/sky')}
          onJumpBuild={() => navigateTo('/build')}
          onOpenMarket={() => setMarketOpen(true)}
          onToggleHudHidden={() => setHudHidden((v) => !v)}
        />
      )}

      {toast && <Toast text={toast.text} err={toast.err} />}
    </>
  )
}
