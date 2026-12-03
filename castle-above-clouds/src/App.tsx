import { Camera, Pause, Play, Redo2, ScrollText, Share2, Undo2, WandSparkles, Workflow, X } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type AppRoute, navigateTo, parseRoute } from './app/router'
import { isItemUnlocked } from './domain/cosmetics'
import { layoutSharedSky } from './domain/elo'
import { TriggerRuntime } from './domain/triggers'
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
  Challenge,
  ChallengeEntry,
  CosmeticItem,
  DuelMatchup,
  DuelVoteResult,
  EntitySelection,
  GuestLantern,
  MagicSpellResult,
  PublishedWorld,
  SkyBridge,
  SkyGuild,
  SkyNode,
  StatementResult,
  TableSchemaInfo,
  TemplateId,
  TriggerEventType,
  WeatherPreset,
  WorldSnapshot,
  WorldTriggerRow,
} from './sql/types'
import { computeWorldStats } from './sql/validator'
import { ArchitectRuneDrawer } from './ui/ArchitectRuneDrawer'
import { BlitzOverlay } from './ui/BlitzOverlay'
import { BuildDock } from './ui/BuildDock'
import { CloudDuelOverlay } from './ui/CloudDuelOverlay'
import { GuildBridgeModal } from './ui/GuildBridgeModal'
import { InspectorPopover } from './ui/InspectorPopover'
import { LivingTriggersDrawer } from './ui/LivingTriggersDrawer'
import { MagicWandBar } from './ui/MagicWandBar'
import { AuthShareModal, CaptureModal, ExploreModal, GuestLanternModal, TemplateModal } from './ui/Modals'
import { AdminPanelModal, ArenaModal, ShopModal } from './ui/Phase2Modals'
import { IconButton } from './ui/kit'
import { CrownHorizonPopup, SharedSkyHud } from './ui/SharedSkyHud'
import { VisitorBar } from './ui/VisitorBar'
import { CameraTools, GameMenu, HomeMenu, type NavTarget, type ShellMode, Toast, TopBar } from './ui/Shell'
import { ECONOMY } from './domain/cosmetics'
import { blitzThemeTitle, catalogName, challengeTitle, cosmeticName, weatherName } from './i18n/content'
import { usePrefs } from './i18n/prefs'
import type { TKey } from './i18n/th'

export function App() {
  const repo = useMemo(() => getRepository(), [])
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const labelsRef = useRef<HTMLDivElement | null>(null)
  const sceneRef = useRef<CastleSceneController | null>(null)
  const dbRef = useRef<CastleDbClient | null>(null)

  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname))
  const [session, setSession] = useState<AuthSession | null>(null)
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
  const [adminOpen, setAdminOpen] = useState(false)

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
  const [blitzState, setBlitzState] = useState<BlitzRoomState | null>(null)
  const [blitzRunNonce, setBlitzRunNonce] = useState(0)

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
    setToast({ text, err })
    setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 3600)
  }, [])

  const isVisitorMode = route.kind === 'visit_slug' || route.kind === 'visit_user'
  const isHomeHero = route.kind === 'home'
  const isSkyMode = route.kind === 'sky'
  const isDuelMode = route.kind === 'duel'
  const isBlitzMode = route.kind === 'blitz'
  const isBuilderMode = !isHomeHero && !isVisitorMode && !isSkyMode && !isDuelMode && !isBlitzMode
  const canEditIsland = isBuilderMode || (isBlitzMode && blitzState?.phase === 'building')
  const isOwnerOfPublished = Boolean(session && publishedWorld && session.userId === publishedWorld.owner_id)
  const unlockedItems = session?.profile.unlocked_items ?? []
  const snapshotRef = useRef<WorldSnapshot | null>(null)
  snapshotRef.current = snapshot
  const isVisitorRef = useRef(isVisitorMode)
  isVisitorRef.current = isVisitorMode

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

  // Auth listener
  useEffect(() => {
    repo.getSession().then(setSession).catch(() => {})
    return repo.onAuthChange(setSession)
  }, [repo])

  // Procedural Web Audio lifecycle (unlock on first user gesture)
  useEffect(() => {
    const engine = new ProceduralAudioEngine()
    audioRef.current = engine
    setAudioMuted(engine.isMuted())
    const unlockOnce = () => {
      engine.unlock()
      window.removeEventListener('pointerdown', unlockOnce)
      window.removeEventListener('keydown', unlockOnce)
    }
    window.addEventListener('pointerdown', unlockOnce, { passive: true })
    window.addEventListener('keydown', unlockOnce, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlockOnce)
      window.removeEventListener('keydown', unlockOnce)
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
      opts: { snapshotOverride?: WorldSnapshot; singleTrigger?: WorldTriggerRow; ignoreCooldown?: boolean } = {},
    ) => {
      const db = dbRef.current
      const scene = sceneRef.current
      const snap = opts.snapshotOverride ?? snapshotRef.current
      if (!db || !scene || !snap) return
      const list = opts.singleTrigger ? [opts.singleTrigger] : (snap.triggers ?? [])
      if (list.length === 0) return

      const outcomes = await triggerRuntimeRef.current.dispatch(
        eventType,
        list,
        async (sql, tr) => {
          const res = await db.runSql(sql, undefined, {
            source: 'trigger',
            summary: `Trigger: ${tr.name}`,
            skipLog: true,
          })
          if (res.ok) {
            setSnapshot(res.snapshot)
            scene.applySnapshot(res.snapshot, { animate: true })
            setLastSqlTick(`${tr.name}: ${sql.replace(/\s+/g, ' ').slice(0, 72)}`)
            if (!isVisitorRef.current && !blitzRef.current) {
              repo.saveLocalDraft(res.snapshot, res.actionLog)
            }
          }
          return { ok: res.ok, error: res.run.error }
        },
        ctx,
        { ignoreCooldown: opts.ignoreCooldown },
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
      setDuelLoading(true)
      setDuelResult(null)
      try {
        const ch = challengeOverride ?? activeChallenge ?? (await repo.getActiveChallenge())
        if (!ch) {
          setDuelMatchup(null)
          return
        }
        const pair = await repo.getNextDuelMatchup(ch.id, recentDuelPairsRef.current)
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
        notify(err instanceof Error ? err.message : String(err), true)
      } finally {
        setDuelLoading(false)
      }
    },
    [activeChallenge, notify, repo],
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
        await commitUiMutation(
          'UPDATE buildings SET island_id = ?, x = ?, z = ?, rot_y = ? WHERE id = ?;',
          [islandId, x, z, rotY, movingEntity.id],
          t('log.moveBuilding', { id: movingEntity.id }),
        )
        audioRef.current?.playPlace()
        notify(t('toast.movedBuilding'))
      } else if (movingEntity.table === 'decorations') {
        await commitUiMutation(
          'UPDATE decorations SET island_id = ?, x = ?, z = ?, y_offset = ?, rot_y = ? WHERE id = ?;',
          [islandId, x, z, yOffset, rotY, movingEntity.id],
          t('log.moveDecoration', { id: movingEntity.id }),
        )
        audioRef.current?.playPlace()
        notify(t('toast.movedDecoration'))
      }
      setActivePlaceItem(null)
      setIsMoving(false)
      return
    }

    if (item.category === 'building') {
      await commitUiMutation(
        'INSERT INTO buildings (island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?);',
        [islandId, item.label, item.kind, color, x, z, rotY, scale],
        t('log.placeBuilding', { name: catalogName(item, lang) }),
      )
      audioRef.current?.playPlace()
      notify(t('toast.placed', { name: catalogName(item, lang) }))
    } else if (item.category === 'decoration') {
      await commitUiMutation(
        'INSERT INTO decorations (island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (?, ?, ?, ?, ?, ?, ?, ?);',
        [islandId, item.kind, color, x, z, yOffset, rotY, scale],
        t('log.placeDecoration', { name: catalogName(item, lang) }),
      )
      audioRef.current?.playPlace()
      notify(t('toast.placed', { name: catalogName(item, lang) }))
    } else if (item.category === 'lantern') {
      await commitUiMutation(
        'INSERT INTO lanterns (building_id, island_id, brightness, active, color, x, z) VALUES (NULL, ?, 0.9, 1, ?, ?, ?);',
        [islandId, color, x, z],
        t('log.placeLantern', { color: colorLabel(color) }),
      )
      audioRef.current?.playLantern()
      notify(t('toast.lanternPlaced'))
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

  // Load scene & data whenever route changes
  useEffect(() => {
    if (!ready || !dbRef.current || !sceneRef.current) return
    const db = dbRef.current
    const scene = sceneRef.current
    let cancelled = false

    async function loadForRoute() {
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
        setBlitzState(null)
      }

      // Route-triggered modals
      setExploreOpen(route.kind === 'explore')
      setArenaOpen(route.kind === 'arena')
      setShopOpen(route.kind === 'shop')
      setAdminOpen(route.kind === 'admin')

      // Dedicated Phase 2 Full-Screen 3D Modes
      if (route.kind === 'sky') {
        setRuneOpen(false)
        const [nodes, social] = await Promise.all([refreshSharedSkyData(), refreshSocialSkyData()])
        if (!cancelled) {
          scene.enterSharedSkyMode(nodes)
          scene.syncSharedSkySocial(social.bridges, social.guilds, activeGuildFilter)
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
        const myName = session?.profile.display_name || session?.profile.username || 'Sky Architect'
        const starter = createBlitzStarterSnapshot(`${myName}'s Keep`, theme.recommendedWeather)
        const opened = await db.openSnapshot(starter, [])
        if (cancelled) return
        setPublishedWorld(null)
        setGuestLanterns([])
        scene.syncGuestLanterns([], false)
        scene.setChampionCrown(null)
        setSnapshot(opened.snapshot)
        setActionLog(opened.actionLog)
        setCanUndo(false)
        setCanRedo(false)
        scene.applySnapshot(opened.snapshot, { animate: false })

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
        setBlitzState(initial)
        scene.enterBlitzMode(initial.players, blitzSelfIdRef.current, initial.theme.recommendedWeather)
        return
      }

      // Single-island modes: refresh Crown Sky Top 3 for distant horizon in /build
      const nodes = await refreshSharedSkyData()
      const top3 = nodes.slice(0, 3)

      if (route.kind === 'visit_slug' || route.kind === 'visit_user') {
        setRuneOpen(false)
        scene.enterSingleMode([])
        const world =
          route.kind === 'visit_slug'
            ? await repo.getWorldBySlug(route.slug)
            : await repo.getWorldByUsername(route.username)
        if (cancelled) return
        if (!world) {
          notify(tRef.current('toast.visitNotFound'), true)
          navigateTo('/')
          return
        }
        setPublishedWorld(world)
        const opened = await db.openSnapshot(world.snapshot, world.action_log)
        if (cancelled) return
        setSnapshot(opened.snapshot)
        setActionLog(opened.actionLog)
        setCanUndo(false)
        setCanRedo(false)
        scene.applySnapshot(opened.snapshot, { animate: false })
        scene.setChampionCrown(world.crown_rank)
        scene.resetCamera()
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
        if (w && !cancelled) {
          setPublishedWorld(w)
          const opened = await db.openSnapshot(w.snapshot, w.action_log)
          setSnapshot(opened.snapshot)
          setActionLog(opened.actionLog)
          setCanUndo(opened.canUndo)
          setCanRedo(opened.canRedo)
          scene.applySnapshot(opened.snapshot, { animate: false })
          scene.setChampionCrown(w.crown_rank)
          const gls = await repo.listGuestLanterns(w.id)
          if (!cancelled) {
            setGuestLanterns(gls)
            scene.syncGuestLanterns(gls, false)
          }
          return
        }
      }

      const draft = repo.loadLocalDraft()
      const opened = draft
        ? await db.openSnapshot(draft.snapshot, draft.actionLog)
        : await db.openTemplate('starter_keep')
      if (cancelled) return
      setPublishedWorld(null)
      setGuestLanterns([])
      scene.syncGuestLanterns([], false)
      scene.setChampionCrown(null)
      setSnapshot(opened.snapshot)
      setActionLog(opened.actionLog)
      setCanUndo(opened.canUndo)
      setCanRedo(opened.canRedo)
      scene.applySnapshot(opened.snapshot, { animate: false })
    }

    loadForRoute().catch((err) => {
      if (!cancelled) notify(err instanceof Error ? err.message : String(err), true)
    })

    return () => {
      cancelled = true
    }
  }, [
    ready,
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
    if (blitzState.phase === 'building' && blitzState.remainingSec <= 10 && blitzState.remainingSec > 0) {
      audioRef.current?.playBlitzTick(blitzState.remainingSec <= 3)
    }
    if (blitzState.phase === 'touring') {
      sceneRef.current?.cancelPlacement(false)
      setWandOpen(false)
      const target = blitzState.players[blitzState.tourIndex]
      if (target) {
        sceneRef.current?.focusBlitzPlayer(target.id, blitzSelfIdRef.current)
      }
    }
    if (blitzState.phase === 'results' && !blitzState.rewardClaimed && blitzRef.current) {
      audioRef.current?.playFanfare()
      const ranked = blitzRef.current.getRankedPlayers()
      const myIdx = ranked.findIndex((p) => p.id === blitzSelfIdRef.current)
      const placement = myIdx >= 0 ? myIdx + 1 : ranked.length
      blitzRef.current.markRewardClaimed(0)
      repo
        .awardBlitzReward(placement, ranked.length)
        .then(async ({ stardustAwarded }) => {
          blitzRef.current?.markRewardClaimed(stardustAwarded)
          const fresh = await repo.getSession()
          if (fresh) setSession(fresh)
        })
        .catch(() => {})
    }
  }, [isBlitzMode, blitzState, repo])

  // Refresh challenges whenever Arena or Admin modal opens
  useEffect(() => {
    if (arenaOpen || adminOpen) {
      refreshChallengesData().catch(() => {})
      repo.listPublicWorlds('elo').then(setExploreWorlds).catch(() => {})
    }
  }, [arenaOpen, adminOpen, refreshChallengesData, repo])

  // Shift camera slightly when Rune drawer is open
  useEffect(() => {
    sceneRef.current?.setDrawerOffset(runeOpen)
  }, [runeOpen])

  // Fetch Explore Gallery whenever opened or sort changes
  useEffect(() => {
    if (!exploreOpen) return
    setExploreLoading(true)
    repo
      .listPublicWorlds(exploreSort)
      .then(setExploreWorlds)
      .catch(() => {})
      .finally(() => setExploreLoading(false))
  }, [exploreOpen, exploreSort, repo])

  // Time-Lapse Playback loop
  useEffect(() => {
    if (!timeLapseOpen || !timeLapsePlaying) return
    if (timeLapseStep >= actionLog.length) {
      setTimeLapsePlaying(false)
      return
    }
    const delayMs = Math.max(180, Math.round(950 / timeLapseSpeed))
    const timer = setTimeout(async () => {
      const nextStep = Math.min(actionLog.length, timeLapseStep + 1)
      const res = await dbRef.current?.replay(nextStep)
      if (res?.ok) {
        sceneRef.current?.applySnapshot(res.snapshot, { animate: true })
        setTimeLapseStep(nextStep)
      }
    }, delayMs)
    return () => clearTimeout(timer)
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
    if (isSkyMode || isDuelMode || isHomeHero || isVisitorMode) {
      navigateTo('/build')
    }
    if (item.category === 'weather') {
      handleWeatherChange(item.kind as WeatherPreset)
      notify(t('toast.weatherSet', { name: cosmeticName(item, lang) }))
    } else if (item.category === 'decoration') {
      const cat = findCatalogItem('decoration', item.kind)
      if (cat) {
        setTimeout(() => handleSelectCatalogItem(cat), 120)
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

  const handleExecuteMagicSpell = async (spell: MagicSpellResult) => {
    const db = dbRef.current
    const scene = sceneRef.current
    if (!db || !scene || !spell.ok || !spell.sql) return
    const res = await db.runSql(spell.sql, undefined, {
      source: 'wand',
      summary: spell.summary,
    })
    if (!res.ok) {
      notify(res.run.error ?? t('toast.spellFailed'), true)
      return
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
      const res = await db.runSql(sql, companion)
      setSnapshot(res.snapshot)
      setActionLog(res.actionLog)
      setCanUndo(res.canUndo)
      setCanRedo(res.canRedo)
      scene.applySnapshot(res.snapshot, { animate: true })
      if (blitzRef.current) blitzRef.current.updateSelfSnapshot(res.snapshot, true)
      else if (isBuilderMode) repo.saveLocalDraft(res.snapshot, res.actionLog)

      if (!res.ok) {
        setSqlErr(true)
        setSqlStatus(t('sql.error', { msg: res.run.error ?? '' }))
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
    else repo.saveLocalDraft(res.snapshot, res.actionLog)
    if (res.undone) notify(t('toast.undone', { what: res.undone }))
  }

  const handleRedo = async () => {
    const res = await dbRef.current?.redo()
    if (!res?.ok) return
    setSnapshot(res.snapshot)
    setActionLog(res.actionLog)
    setCanUndo(res.canUndo)
    setCanRedo(res.canRedo)
    sceneRef.current?.applySnapshot(res.snapshot, { animate: true })
    if (blitzRef.current) blitzRef.current.updateSelfSnapshot(res.snapshot, true)
    else repo.saveLocalDraft(res.snapshot, res.actionLog)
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
    URL.revokeObjectURL(url)
    notify(t('toast.exportSql'))
  }

  const handleExportDb = async () => {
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
    URL.revokeObjectURL(url)
    notify(t('toast.exportDb'))
  }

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

  const dockTools = (
    <>
      <IconButton label={t('tool.undo')} icon={Undo2} disabled={!canUndo} onClick={handleUndo} ghost />
      <IconButton label={t('tool.redo')} icon={Redo2} disabled={!canRedo} onClick={handleRedo} ghost />
      <span className="sep" aria-hidden="true" />
      <IconButton label={t('tool.wand')} icon={WandSparkles} pressed={wandOpen} onClick={() => setWandOpen((v) => !v)} ghost />
      {isBuilderMode ? (
        <>
          <IconButton
            label={t('tool.triggers')}
            icon={Workflow}
            pressed={triggersOpen}
            badge={snapshot?.triggers?.length || null}
            onClick={() => setTriggersOpen((v) => !v)}
            ghost
          />
          <IconButton label={t('tool.rune')} icon={ScrollText} pressed={runeOpen} onClick={() => setRuneOpen((v) => !v)} ghost />
          <span className="sep" aria-hidden="true" />
          <IconButton label={t('tool.photo')} icon={Camera} onClick={() => setCaptureModalOpen(true)} ghost />
          <button type="button" className="btn btn--primary btn--sm" aria-label={t('tool.share')} onClick={() => setAuthModalOpen(true)}>
            <Share2 size={15} aria-hidden="true" />
            <span>{t('tool.share')}</span>
          </button>
        </>
      ) : null}
    </>
  )

  return (
    <>
      <canvas ref={canvasRef} className="scene-canvas" aria-label={t('brand.name')} />
      <div ref={labelsRef} className="label-layer" aria-hidden="true" />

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
        stardust={session ? session.profile.stardust : null}
        onNavigate={handleNavigate}
        onHome={() => navigateTo('/')}
        onOpenShop={() => setShopOpen(true)}
        onOpenAccount={() => setAuthModalOpen(true)}
        onOpenMenu={() => setMenuOpen(true)}
      />

      {isHomeHero && <HomeMenu onNavigate={handleNavigate} />}

      {/* Shared Sky (/sky) */}
      {isSkyMode && (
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

      {/* Sky Blitz (/blitz) */}
      {isBlitzMode && blitzState && (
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
            blitzRef.current?.startMatch()
            audioRef.current?.playFanfare()
            notify(t('toast.blitzStart', { theme: blitzThemeTitle(blitzState.theme, lang) }))
          }}
          onFinishBuildingNow={() => blitzRef.current?.finishBuildingNow()}
          onAdvanceTour={() => blitzRef.current?.advanceTourStep()}
          onCastVote={(targetId, stars) => {
            const ok = blitzRef.current?.castVote(targetId, stars)
            if (ok) {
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
            repo.saveLocalDraft(snapshot, actionLog)
            if (session) {
              const thumb = sceneRef.current?.captureThumbnail() ?? null
              const autoSlug = sanitizeSlug(`blitz-${blitzState.roomCode}-${Date.now().toString(36)}`)
              await repo.saveWorld({
                slug: autoSlug,
                title: `${blitzState.theme.title} (${blitzState.roomCode})`,
                snapshot,
                actionLog,
                thumbnailDataUrl: thumb,
                isPublic: true,
              })
            }
            notify(t('toast.blitzSaved'))
          }}
          onPlayAgain={() => setBlitzRunNonce((n) => n + 1)}
          onLeaveBlitz={() => navigateTo('/build')}
        />
      )}

      {/* Blind duel (/duel) */}
      {isDuelMode && (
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
            setDuelVoting(true)
            try {
              const win = winnerSide === 'A' ? duelMatchup.entryA : duelMatchup.entryB
              const lose = winnerSide === 'A' ? duelMatchup.entryB : duelMatchup.entryA
              const res = await repo.castDuelVote(duelMatchup.challenge.id, win.id, lose.id)
              setDuelResult(res)
              sceneRef.current?.updateDuelLabels(
                `${duelMatchup.entryA.world.title} (@${duelMatchup.entryA.world.owner_username})`,
                `${duelMatchup.entryB.world.title} (@${duelMatchup.entryB.world.owner_username})`,
              )
              sceneRef.current?.focusDuelSide('both', 1.2)
              setDuelSide('both')
              const fresh = await repo.getSession()
              if (fresh) setSession(fresh)
            } catch (err) {
              notify(err instanceof Error ? err.message : String(err), true)
            } finally {
              setDuelVoting(false)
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

      {(isBuilderMode || isVisitorMode) && (
        <CameraTools
          showTimeLapse={isBuilderMode}
          timeLapseOpen={timeLapseOpen}
          autoOrbit={autoOrbit}
          lampTags={lampTags}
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
        onClose={() => setTriggersOpen(false)}
        onCreateTrigger={async (input) => {
          await commitUiMutation(
            'INSERT INTO world_triggers (name, event_type, condition_json, sql_action, enabled, cooldown_sec) VALUES (?, ?, ?, ?, 1, ?);',
            [input.name, input.event_type, input.condition_json, input.sql_action, input.cooldown_sec],
            t('log.addRule', { name: input.name }),
          )
          audioRef.current?.playTriggerFire()
          notify(t('toast.ruleAdded', { name: input.name }))
        }}
        onToggleTrigger={async (id, enabled) => {
          await commitUiMutation(
            'UPDATE world_triggers SET enabled = ? WHERE id = ?;',
            [enabled, id],
            enabled ? t('log.ruleOn', { id }) : t('log.ruleOff', { id }),
          )
        }}
        onDeleteTrigger={async (id) => {
          await commitUiMutation('DELETE FROM world_triggers WHERE id = ?;', [id], t('log.ruleDelete', { id }))
          audioRef.current?.playDelete()
          notify(t('toast.ruleRemoved'))
        }}
        onTestFireTrigger={async (tr) => {
          await fireLivingTriggers(tr.event_type, {}, { singleTrigger: tr, ignoreCooldown: true })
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

      {isBuilderMode && !runeOpen && tickerEnabled && lastSqlTick && !timeLapseOpen && (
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

      {(canEditIsland || isVisitorMode) && (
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
            await commitUiMutation(
              `DELETE FROM ${sel.table} WHERE id = ?;`,
              [sel.id],
              t('log.delete', { what: t(`log.what.${sel.table}` as TKey), id: sel.id }),
            )
            audioRef.current?.playDelete()
            setSelection(null)
            sceneRef.current?.setSelection(null)
          }}
          onDeleteGuestLantern={async (lanternId) => {
            if (!publishedWorld) return
            await repo.deleteGuestLantern(publishedWorld.id, lanternId)
            const next = guestLanterns.filter((g) => g.id !== lanternId)
            setGuestLanterns(next)
            setSelectedGuestLantern(null)
            sceneRef.current?.syncGuestLanterns(next, false)
            notify(t('toast.guestRemoved'))
          }}
        />
      )}

      {canEditIsland && (
        <BuildDock
          stats={stats}
          activeItem={activePlaceItem}
          activeColor={placeColor}
          activeScale={placeScale}
          isMoving={isMoving}
          unlockedItems={unlockedItems}
          challengeMode={challengeBuildMode}
          tools={dockTools}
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
            if (res?.lastInsertId) sceneRef.current?.focusEntity('islands', res.lastInsertId)
            notify(t('toast.islandAdded'))
          }}
          onConnectRoute={async () => {
            if (!snapshot || snapshot.islands.length < 2) return
            const first = snapshot.islands[0].id
            const last = snapshot.islands[snapshot.islands.length - 1].id
            await commitUiMutation(
              'INSERT INTO routes (from_island_id, to_island_id, route_type) VALUES (?, ?, ?);',
              [first, last, 'lantern path'],
              t('log.route', { a: first, b: last }),
            )
            notify(t('toast.routeAdded'))
          }}
        />
      )}

      {isVisitorMode && publishedWorld && (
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
            notify(t('toast.signedOut'))
          }}
          onPublish={async ({ title, slug, isPublic }) => {
            if (!snapshot) throw new Error(t('err.noWorld'))
            const thumb = sceneRef.current?.captureThumbnail() ?? null
            const saved = await repo.saveWorld({
              worldId: publishedWorld?.id,
              slug,
              title,
              snapshot: { ...snapshot, meta: { ...snapshot.meta, title } },
              actionLog,
              thumbnailDataUrl: thumb,
              isPublic,
            })
            setPublishedWorld(saved)
            refreshSharedSkyData().catch(() => {})
            notify(t('toast.published'))
            return saved
          }}
          onOpenVisit={(slug) => navigateTo(`/visit/${slug}`)}
        />
      )}

      {lanternModalOpen && (
        <GuestLanternModal
          worldTitle={publishedWorld?.title ?? ''}
          defaultName={session?.profile.display_name ?? ''}
          onClose={() => setLanternModalOpen(false)}
          onSubmit={async (input) => {
            if (!publishedWorld) return
            const created = await repo.releaseGuestLantern(publishedWorld.id, input)
            const next = [created, ...guestLanterns]
            setGuestLanterns(next)
            sceneRef.current?.syncGuestLanterns(next, true)
            audioRef.current?.playLantern()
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
          onCapturePostcard={(aspect) =>
            sceneRef.current!.capturePostcard({
              aspect,
              title: snapshot?.meta.title ?? 'Castle Above Clouds',
              author: publishedWorld?.owner_username ?? session?.profile.username ?? 'sky_architect',
              weather: snapshot?.meta.weather ?? 'moonlit',
              altitude: stats.maxAltitude,
              shareUrl: publishedWorld ? `${window.location.origin}/visit/${publishedWorld.slug}` : undefined,
            })
          }
          onRecordReel={(onProgress) => sceneRef.current!.recordAutoReel(8, onProgress)}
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
          currentSnapshot={snapshot}
          publishedWorld={publishedWorld}
          session={session}
          onClose={() => {
            setArenaOpen(false)
            if (route.kind === 'arena') navigateTo('/build')
          }}
          onSubmitCurrentWorld={async (challengeId) => {
            if (!snapshot || !session) throw new Error(t('err.signInFirst'))
            let world = publishedWorld
            if (!world || world.owner_id !== session.userId) {
              const thumb = sceneRef.current?.captureThumbnail() ?? null
              const autoSlug = sanitizeSlug(`${snapshot.meta.title}-${session.profile.username}`) || `sky-${Date.now().toString(36)}`
              world = await repo.saveWorld({
                slug: autoSlug,
                title: snapshot.meta.title,
                snapshot,
                actionLog,
                thumbnailDataUrl: thumb,
                isPublic: true,
              })
              setPublishedWorld(world)
            }
            const { stardustAwarded } = await repo.submitChallengeEntry(challengeId, world.id)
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
          onClose={() => {
            setShopOpen(false)
            if (route.kind === 'shop') navigateTo('/build')
          }}
          onUnlock={async (itemKey) => {
            await repo.unlockCosmetic(itemKey)
            const fresh = await repo.getSession()
            if (fresh) setSession(fresh)
            notify(t('toast.unlocked'))
          }}
          onEquipItem={handleEquipShopItem}
          onEnterDuel={() => navigateTo('/duel')}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

      {adminOpen && (
        <AdminPanelModal
          repoMode={repo.mode}
          session={session}
          challenges={challenges}
          worlds={exploreWorlds}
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
            setExploreWorlds(await repo.listPublicWorlds('elo'))
            notify(nextPub ? t('toast.worldPublic') : t('toast.worldHidden'))
          }}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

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
          onAdmin={() => setAdminOpen(true)}
        />
      )}

      {toast && <Toast text={toast.text} err={toast.err} />}
    </>
  )
}
