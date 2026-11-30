import {
  Camera,
  CloudLightning,
  CloudSnow,
  Compass,
  Crown,
  Flame,
  Globe,
  History,
  Lightbulb,
  Lock,
  Moon,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Share2,
  Shield,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Swords,
  Trophy,
  Undo2,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type AppRoute, navigateTo, parseRoute } from './app/router'
import { isItemUnlocked } from './domain/cosmetics'
import { layoutSharedSky } from './domain/elo'
import { CastleSceneController, type PlacementCommitPayload } from './engine/CastleSceneController'
import { type CatalogItem, findCatalogItem } from './engine/catalog'
import { WEATHER_LIST } from './engine/weather'
import { type AuthSession, getRepository, sanitizeSlug } from './services'
import { CastleDbClient } from './sql/client'
import { exportSqlScroll } from './sql/engine'
import { planQuery } from './sql/queryPlanner'
import type {
  ActionLogRow,
  Challenge,
  ChallengeEntry,
  CosmeticItem,
  DuelMatchup,
  DuelVoteResult,
  EntitySelection,
  GuestLantern,
  PublishedWorld,
  SkyNode,
  StatementResult,
  TableSchemaInfo,
  TemplateId,
  WeatherPreset,
  WorldSnapshot,
} from './sql/types'
import { computeWorldStats } from './sql/validator'
import { ArchitectRuneDrawer } from './ui/ArchitectRuneDrawer'
import { BuildDock } from './ui/BuildDock'
import { CloudDuelOverlay } from './ui/CloudDuelOverlay'
import { InspectorPopover } from './ui/InspectorPopover'
import { AuthShareModal, CaptureModal, ExploreModal, GuestLanternModal, TemplateModal } from './ui/Modals'
import { AdminPanelModal, ArenaModal, ShopModal } from './ui/Phase2Modals'
import { CrownHorizonPopup, SharedSkyHud } from './ui/SharedSkyHud'

const WEATHER_ICONS: Record<WeatherPreset, React.ReactNode> = {
  moonlit: <Moon size={13} />,
  dawn: <Sunrise size={13} />,
  sunset: <Sunset size={13} />,
  storm: <CloudLightning size={13} />,
  aurora: <Sparkles size={13} />,
  snow: <CloudSnow size={13} />,
  eclipse: <Sun size={13} color="#ff8547" />,
}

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

  const [exploreWorlds, setExploreWorlds] = useState<PublishedWorld[]>([])
  const [exploreLoading, setExploreLoading] = useState(false)
  const [exploreSort, setExploreSort] = useState<'popular' | 'recent'>('popular')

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
  const isBuilderMode = !isHomeHero && !isVisitorMode && !isSkyMode && !isDuelMode
  const isOwnerOfPublished = Boolean(session && publishedWorld && session.userId === publishedWorld.owner_id)
  const unlockedItems = session?.profile.unlocked_items ?? []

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
            { a: 'CONTENDER A', b: 'CONTENDER B' },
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
        notify(res.error ?? 'SQL Error', true)
        return null
      }
      setSnapshot(res.snapshot)
      setActionLog(res.actionLog)
      setCanUndo(res.canUndo)
      setCanRedo(res.canRedo)
      setLastSqlTick(res.sqlText)
      scene.applySnapshot(res.snapshot, { animate: true })
      if (!isVisitorMode) repo.saveLocalDraft(res.snapshot, res.actionLog)
      return res
    },
    [isVisitorMode, notify, repo],
  )

  // Handle placement commit coming from Three.js pointer click
  const commitPlacementRef = useRef<(payload: PlacementCommitPayload) => void>(() => {})
  commitPlacementRef.current = async (payload) => {
    if (!isBuilderMode) return
    const { item, islandId, x, z, yOffset, rotY, scale, color, movingEntity } = payload

    if (movingEntity) {
      if (movingEntity.table === 'buildings') {
        await commitUiMutation(
          'UPDATE buildings SET island_id = ?, x = ?, z = ?, rot_y = ? WHERE id = ?;',
          [islandId, x, z, rotY, movingEntity.id],
          `ย้ายอาคาร #${movingEntity.id}`,
        )
        notify('ย้ายตำแหน่งอาคารแล้ว')
      } else if (movingEntity.table === 'decorations') {
        await commitUiMutation(
          'UPDATE decorations SET island_id = ?, x = ?, z = ?, y_offset = ?, rot_y = ? WHERE id = ?;',
          [islandId, x, z, yOffset, rotY, movingEntity.id],
          `ย้ายของตกแต่ง #${movingEntity.id}`,
        )
        notify('ย้ายตำแหน่งของตกแต่งแล้ว')
      }
      setActivePlaceItem(null)
      setIsMoving(false)
      return
    }

    if (item.category === 'building') {
      await commitUiMutation(
        'INSERT INTO buildings (island_id, name, type, roof_color, occupied, x, z, rot_y, scale) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?);',
        [islandId, item.label, item.kind, color, x, z, rotY, scale],
        `วาง ${item.thaiLabel}`,
      )
      notify(`วาง ${item.thaiLabel} บนเกาะแล้ว ✨`)
    } else if (item.category === 'decoration') {
      await commitUiMutation(
        'INSERT INTO decorations (island_id, kind, color, x, z, y_offset, rot_y, scale) VALUES (?, ?, ?, ?, ?, ?, ?, ?);',
        [islandId, item.kind, color, x, z, yOffset, rotY, scale],
        `ตกแต่ง ${item.thaiLabel}`,
      )
      notify(`เพิ่ม ${item.thaiLabel} แล้ว ✨`)
    } else if (item.category === 'lantern') {
      await commitUiMutation(
        'INSERT INTO lanterns (building_id, island_id, brightness, active, color, x, z) VALUES (NULL, ?, 0.9, 1, ?, ?, ?);',
        [islandId, color, x, z],
        `วางเสาตะเกียงสี ${color}`,
      )
      notify(`จุดตะเกียงสี ${color} แล้ว`)
    }
  }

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
        }
      },
      onSelectGuestLantern: (gl) => {
        setSelectedGuestLantern(gl)
        if (gl) {
          setSelection(null)
          setSelectedSkyNode(null)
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

      // Route-triggered modals
      setExploreOpen(route.kind === 'explore')
      setArenaOpen(route.kind === 'arena')
      setShopOpen(route.kind === 'shop')
      setAdminOpen(route.kind === 'admin')

      // Dedicated Phase 2 Full-Screen 3D Modes
      if (route.kind === 'sky') {
        setRuneOpen(false)
        const nodes = await refreshSharedSkyData()
        if (!cancelled) scene.enterSharedSkyMode(nodes)
        return
      }

      if (route.kind === 'duel') {
        setRuneOpen(false)
        const ch = await refreshChallengesData()
        if (!cancelled) await loadNextDuel(ch)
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
          notify('ไม่พบเกาะที่ต้องการเยี่ยมชม — พากลับมาหน้าหลัก', true)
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
  }, [ready, route, repo, notify, refreshSharedSkyData, refreshChallengesData, loadNextDuel])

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
      notify('ยังไม่มีประวัติการสร้างสำหรับเล่น Time-Lapse — ลองวางตึกหรือของแต่งก่อนนะครับ')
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
      notify('ปลดล็อกสภาพอากาศสุริยุปราคาได้ในร้าน Stardust ✨')
      setShopOpen(true)
      return
    }
    if (isVisitorMode) {
      sceneRef.current?.setWeather(preset)
      setSnapshot((s) => (s ? { ...s, meta: { ...s.meta, weather: preset } } : s))
      return
    }
    await commitUiMutation(
      "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('weather', ?);",
      [preset],
      `เปลี่ยนอากาศเป็น ${preset}`,
    )
  }

  const handleTitleCommit = async (newTitle: string) => {
    const clean = newTitle.trim()
    if (!clean || !snapshot || clean === snapshot.meta.title || !isBuilderMode) return
    await commitUiMutation(
      "INSERT OR REPLACE INTO world_meta (key, value) VALUES ('title', ?);",
      [clean],
      `ตั้งชื่อเกาะ: ${clean}`,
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
      notify(`เปิดสภาพอากาศ ${item.thaiLabel} แล้ว!`)
    } else if (item.category === 'decoration') {
      const cat = findCatalogItem('decoration', item.kind)
      if (cat) {
        setTimeout(() => handleSelectCatalogItem(cat), 120)
        notify(`เลือกวาง ${item.thaiLabel} บนเกาะได้เลย!`)
      }
    } else if (item.category === 'roof') {
      notify(`ปลดล็อก ${item.thaiLabel} แล้ว — คลิกที่อาคารเพื่อเปลี่ยนสีหลังคาได้เลย!`)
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
      if (isBuilderMode) repo.saveLocalDraft(res.snapshot, res.actionLog)

      if (!res.ok) {
        setSqlErr(true)
        setSqlStatus(`SQL ERROR · ${res.run.error}`)
        setLastSqlResult(null)
        return
      }
      const main = res.run.results.filter((r) => r.columns.length > 0).at(-1) ?? null
      setLastSqlResult(main)
      const changes = res.run.results.reduce((acc, r) => acc + (r.changes ?? 0), 0)
      if (plan.kind === 'mutation' || changes > 0) {
        setSqlStatus(`OK · เปลี่ยนข้อมูล ${changes} แถว · ${res.run.ms.toFixed(1)} ms`)
        setLastSqlTick(sql.trim().replace(/\s+/g, ' '))
      } else {
        scene.visualizeSqlPlan(plan, main?.rows ?? [], res.companion)
        setSqlStatus(`OK · ${main?.rows.length ?? 0} แถว · ${res.run.ms.toFixed(1)} ms`)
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
    repo.saveLocalDraft(res.snapshot, res.actionLog)
    if (res.undone) notify(`ย้อนกลับ: ${res.undone}`)
  }

  const handleRedo = async () => {
    const res = await dbRef.current?.redo()
    if (!res?.ok) return
    setSnapshot(res.snapshot)
    setActionLog(res.actionLog)
    setCanUndo(res.canUndo)
    setCanRedo(res.canRedo)
    sceneRef.current?.applySnapshot(res.snapshot, { animate: true })
    repo.saveLocalDraft(res.snapshot, res.actionLog)
    if (res.redone) notify(`ทำซ้ำ: ${res.redone}`)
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
    notify('โหลดเกาะเริ่มต้นใหม่เรียบร้อย')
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
    notify('ดาวน์โหลดสคริปต์ .sql Scroll แล้ว')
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
    notify('ดาวน์โหลดไฟล์ SQLite .db แล้ว')
  }

  return (
    <>
      <canvas ref={canvasRef} className="scene-canvas" aria-label="Castle Above Clouds 3D World" />
      <div ref={labelsRef} className="label-layer" />

      {/* Top Navigation & Weather Bar */}
      <header className="top-bar">
        <div className="top-group">
          <div className="brand-pill glass">
            <button
              style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left' }}
              onClick={() => navigateTo('/')}
            >
              <div className="brand-mark">CASTLE ABOVE CLOUDS</div>
            </button>
            {snapshot && (isBuilderMode || isVisitorMode) && (
              isVisitorMode ? (
                <span style={{ fontFamily: 'var(--serif)', fontSize: 16, fontWeight: 500 }}>
                  {snapshot.meta.title}
                </span>
              ) : (
                <input
                  className="title-input"
                  defaultValue={snapshot.meta.title}
                  key={`title-${snapshot.meta.title}`}
                  onBlur={(e) => handleTitleCommit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                  aria-label="Castle title"
                />
              )
            )}
            {repo.mode === 'local' && !isHomeHero && <span className="mode-badge">LOCAL</span>}
          </div>

          {(isBuilderMode || isVisitorMode) && snapshot && (
            <div className="weather-bar glass" role="group" aria-label="Weather presets">
              {WEATHER_LIST.map((w) => {
                const locked = Boolean(w.lockedKey && !isVisitorMode && !isItemUnlocked(w.lockedKey, unlockedItems))
                return (
                  <button
                    key={w.id}
                    className={`weather-btn ${snapshot.meta.weather === w.id ? 'active' : ''}`}
                    style={locked ? { opacity: 0.65 } : undefined}
                    title={locked ? `${w.thaiLabel} (ปลดล็อกในร้าน Stardust)` : w.thaiLabel}
                    onClick={() => handleWeatherChange(w.id, w.lockedKey)}
                  >
                    {locked ? <Lock size={11} color="#ffd878" /> : WEATHER_ICONS[w.id]}
                    <span>{w.thaiLabel}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="top-group">
          {/* Phase 2 Core Navigation */}
          <button
            className={`pill-btn ${isSkyMode ? 'primary' : ''}`}
            onClick={() => navigateTo('/sky')}
            title="ทะเลเมฆรวม 3D (Altitude = Ranking)"
          >
            <Globe size={14} /> ทะเลเมฆรวม
          </button>

          <button
            className={`pill-btn ${arenaOpen ? 'primary' : ''}`}
            onClick={() => setArenaOpen(true)}
            title="แข่งสร้างเกาะประจำสัปดาห์"
          >
            <Trophy size={14} /> แข่งสัปดาห์นี้
          </button>

          <button
            className={`pill-btn ${isDuelMode ? 'primary' : ''}`}
            onClick={() => navigateTo('/duel')}
            title="โหวตสุ่มดวล 1v1 รับ Stardust"
          >
            <Swords size={14} /> โหวต 1v1
          </button>

          <button
            className="pill-btn stardust-pill"
            onClick={() => setShopOpen(true)}
            title="ร้านปลดล็อกของแต่ง Legendary ด้วย Stardust"
          >
            ✨ {session ? session.profile.stardust : 'Shop'}
          </button>

          {isBuilderMode && (
            <>
              <button className="pill-btn icon-only" disabled={!canUndo} onClick={handleUndo} title="ย้อนกลับ (Undo)">
                <Undo2 size={14} />
              </button>
              <button className="pill-btn icon-only" disabled={!canRedo} onClick={handleRedo} title="ทำซ้ำ (Redo)">
                <Redo2 size={14} />
              </button>
              <button
                className={`pill-btn rune ${runeOpen ? 'active' : ''}`}
                onClick={() => setRuneOpen((v) => !v)}
                title="เปิดโหมด SQL ลับ (⌘K)"
              >
                <Sparkles size={14} /> Rune SQL
              </button>
              <button className="pill-btn icon-only" onClick={() => setTemplateOpen(true)} title="เลือกเกาะเริ่มต้นใหม่">
                <Plus size={14} />
              </button>
            </>
          )}

          {(isBuilderMode || isVisitorMode) && (
            <button className="pill-btn icon-only" onClick={() => setCaptureModalOpen(true)} title="ถ่ายโปสการ์ด & อัดคลิป">
              <Camera size={14} />
            </button>
          )}

          {isBuilderMode && (
            <button className="pill-btn primary" onClick={() => setAuthModalOpen(true)}>
              <Share2 size={14} /> Save & Share
            </button>
          )}

          {(session?.profile.is_admin || repo.mode === 'local') && (
            <button
              className="pill-btn icon-only"
              onClick={() => setAdminOpen(true)}
              title="Admin Panel จัดการรอบแข่งขัน"
            >
              <Shield size={14} color={session?.profile.is_admin ? '#8de6be' : undefined} />
            </button>
          )}

          <button className="pill-btn" onClick={() => setAuthModalOpen(true)}>
            <User size={14} /> {session ? `@${session.profile.username}` : 'Sign In'}
          </button>
        </div>
      </header>

      {/* Landing Hero Overlay on '/' */}
      {isHomeHero && (
        <section className="hero-overlay">
          <div className="hero-kicker">SHARED SKY · FLOATING CASTLE ARENA</div>
          <h1>
            Above the clouds,
            <em>build your kingdom.</em>
          </h1>
          <p>
            สร้างปราสาทลอยฟ้า 3D บนทะเลเมฆเดียวกันกับผู้เล่นอื่น แข่งประกวดประจำสัปดาห์ โหวตดวล 1v1
            ดันความสูงเกาะสู่ <strong>Crown Sky Top 10</strong> และปลดล็อกมังกร ประภาคาร สุริยุปราคาด้วย Stardust!
          </p>
          <div className="hero-actions">
            <button className="hero-btn primary" onClick={() => navigateTo('/build')}>
              <Sparkles size={16} /> เริ่มสร้างปราสาทเลย
            </button>
            <button className="hero-btn" onClick={() => navigateTo('/sky')}>
              <Globe size={16} /> บินชมทะเลเมฆรวม 3D
            </button>
            <button className="hero-btn" onClick={() => navigateTo('/duel')}>
              <Swords size={16} /> โหวต 1v1 รับ Stardust
            </button>
          </div>
        </section>
      )}

      {/* Phase 2: Shared Sky HUD (/sky) */}
      {isSkyMode && (
        <SharedSkyHud
          nodes={skyNodes}
          selectedNode={selectedSkyNode}
          myUsername={session?.profile.username}
          onSelectNode={setSelectedSkyNode}
          onFocusNode={(wid) => sceneRef.current?.focusSkyNode(wid)}
          onFocusCrownRing={() => sceneRef.current?.focusCrownRing()}
          onFocusAllSky={() => sceneRef.current?.focusAllSky()}
          onVisitWorld={(slug) => navigateTo(`/visit/${slug}`)}
          onEnterDuel={() => navigateTo('/duel')}
          onReturnBuild={() => navigateTo('/build')}
        />
      )}

      {/* Phase 2: Blind 1v1 Cloud Duel Overlay (/duel) */}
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

      {/* Crown Horizon Popup when clicking a distant #1-#3 Champion inside /build */}
      {isBuilderMode && selectedSkyNode && (
        <CrownHorizonPopup
          node={selectedSkyNode}
          onClose={() => setSelectedSkyNode(null)}
          onVisit={(slug) => navigateTo(`/visit/${slug}`)}
          onOpenSharedSky={() => navigateTo('/sky')}
        />
      )}

      {/* Right Floating Camera & Time-Lapse Tools */}
      {(isBuilderMode || isVisitorMode) && (
        <div className="right-tools">
          <button
            className={`tool-circle ${timeLapseOpen ? 'active' : ''}`}
            onClick={() => (timeLapseOpen ? exitTimeLapse() : startTimeLapse())}
            title="เล่น SQL Time-Lapse การสร้างเกาะ"
          >
            <History size={16} />
          </button>
          <button className="tool-circle" onClick={() => sceneRef.current?.zoom(0.75)} title="ซูมเข้า">
            <ZoomIn size={16} />
          </button>
          <button className="tool-circle" onClick={() => sceneRef.current?.zoom(1.32)} title="ซูมออก">
            <ZoomOut size={16} />
          </button>
          <button className="tool-circle" onClick={() => sceneRef.current?.resetCamera()} title="รีเซ็ตมุมกล้อง">
            <RotateCcw size={16} />
          </button>
          <button
            className={`tool-circle ${autoOrbit ? 'active' : ''}`}
            onClick={() => {
              const next = !autoOrbit
              setAutoOrbit(next)
              sceneRef.current?.setAutoOrbit(next)
            }}
            title="เปิด/ปิด หมุนกล้องอัตโนมัติ"
          >
            <Crown size={16} />
          </button>
          <button
            className={`tool-circle ${lampTags ? 'active' : ''}`}
            onClick={() => {
              const next = !lampTags
              setLampTags(next)
              sceneRef.current?.setLampTags(next)
            }}
            title="แสดงป้าย ID ตะเกียง"
          >
            <Lightbulb size={16} />
          </button>
        </div>
      )}

      {/* Secret Architect Rune (SQL) Drawer */}
      <ArchitectRuneDrawer
        open={runeOpen && isBuilderMode}
        tickerEnabled={tickerEnabled}
        lastResult={lastSqlResult}
        statusText={sqlStatus}
        statusError={sqlErr}
        running={sqlRunning}
        tables={schemaTables}
        onClose={() => setRuneOpen(false)}
        onRunSql={handleRunSql}
        onToggleTicker={() => setTickerEnabled((v) => !v)}
        onRefreshSchema={handleRefreshSchema}
        onExportSql={handleExportSql}
        onExportDb={handleExportDb}
        onClearViz={() => sceneRef.current?.clearSqlViz()}
      />

      {/* Live SQL Ticker */}
      {isBuilderMode && !runeOpen && tickerEnabled && lastSqlTick && (
        <div className="sql-ticker glass" title={lastSqlTick}>
          SQL ▸ {lastSqlTick}
        </div>
      )}

      {/* Time-Lapse Replay Bar */}
      {timeLapseOpen && (
        <div className="timelapse-bar glass-strong">
          <button className="mini-btn" onClick={() => setTimeLapsePlaying((p) => !p)}>
            {timeLapsePlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <input
            type="range"
            min={0}
            max={actionLog.length}
            value={timeLapseStep}
            onChange={async (e) => {
              const step = Number(e.target.value)
              setTimeLapsePlaying(false)
              setTimeLapseStep(step)
              const res = await dbRef.current?.replay(step)
              if (res?.ok) sceneRef.current?.applySnapshot(res.snapshot, { animate: false })
            }}
            style={{ flex: 1 }}
          />
          <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--warm)', whiteSpace: 'nowrap' }}>
            {timeLapseStep}/{actionLog.length}
          </span>
          <button
            className="mini-btn"
            onClick={() => setTimeLapseSpeed((s) => (s === 1 ? 2 : s === 2 ? 5 : 1))}
          >
            {timeLapseSpeed}x
          </button>
          <button className="mini-btn danger" onClick={exitTimeLapse}>
            ปิด
          </button>
        </div>
      )}

      {/* Object / Guest Lantern Inspector */}
      {(isBuilderMode || isVisitorMode) && (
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
                  `หมุนอาคาร ${b.name}`,
                )
              }
            } else if (sel.table === 'decorations') {
              const d = snapshot.decorations.find((x) => x.id === sel.id)
              if (d) {
                await commitUiMutation(
                  'UPDATE decorations SET rot_y = ? WHERE id = ?;',
                  [+((d.rot_y + delta) % (Math.PI * 2)).toFixed(3), d.id],
                  `หมุนของตกแต่ง #${d.id}`,
                )
              }
            }
          }}
          onChangeBuildingRoof={(id, color) =>
            commitUiMutation('UPDATE buildings SET roof_color = ? WHERE id = ?;', [color, id], `เปลี่ยนสีหลังคาเป็น ${color}`)
          }
          onToggleBuildingOccupied={(id, occ) =>
            commitUiMutation('UPDATE buildings SET occupied = ? WHERE id = ?;', [occ, id], occ ? 'เปิดไฟอาคาร' : 'ปิดไฟอาคาร')
          }
          onRenameBuilding={(id, name) =>
            commitUiMutation('UPDATE buildings SET name = ? WHERE id = ?;', [name, id], `เปลี่ยนชื่ออาคารเป็น ${name}`)
          }
          onAddResident={(buildingId, name, occupation) =>
            commitUiMutation(
              'INSERT INTO residents (building_id, name, occupation, age) VALUES (?, ?, ?, ?);',
              [buildingId, name, occupation || 'villager', 28],
              `เพิ่มชาวเมือง ${name}`,
            )
          }
          onAddBuildingLantern={(buildingId, color) =>
            commitUiMutation(
              'INSERT INTO lanterns (building_id, island_id, brightness, active, color) VALUES (?, NULL, 0.85, 1, ?);',
              [buildingId, color],
              `แขวนตะเกียงบนอาคาร #${buildingId}`,
            )
          }
          onChangeDecorationColor={(id, color) =>
            commitUiMutation('UPDATE decorations SET color = ? WHERE id = ?;', [color, id], `เปลี่ยนสีของตกแต่งเป็น ${color}`)
          }
          onChangeDecorationScale={(id, scale) =>
            commitUiMutation('UPDATE decorations SET scale = ? WHERE id = ?;', [scale, id], `ปรับขนาดของตกแต่ง #${id}`)
          }
          onUpdateLantern={(id, patch) => {
            if (patch.color !== undefined) {
              commitUiMutation('UPDATE lanterns SET color = ? WHERE id = ?;', [patch.color, id], `เปลี่ยนสีไฟตะเกียงเป็น ${patch.color}`)
            } else if (patch.brightness !== undefined) {
              commitUiMutation('UPDATE lanterns SET brightness = ? WHERE id = ?;', [patch.brightness, id], `ปรับความสว่างตะเกียง`)
            } else if (patch.active !== undefined) {
              commitUiMutation('UPDATE lanterns SET active = ? WHERE id = ?;', [patch.active, id], patch.active ? 'เปิดตะเกียง' : 'ปิดตะเกียง')
            }
          }}
          onUpdateIsland={(id, patch) => {
            if (patch.name !== undefined) {
              commitUiMutation('UPDATE islands SET name = ? WHERE id = ?;', [patch.name, id], `เปลี่ยนชื่อเกาะเป็น ${patch.name}`)
            } else if (patch.altitude !== undefined) {
              commitUiMutation('UPDATE islands SET altitude = ? WHERE id = ?;', [patch.altitude, id], `ปรับความสูงเกาะ ${patch.altitude}m`)
            } else if (patch.radius !== undefined) {
              commitUiMutation('UPDATE islands SET radius = ? WHERE id = ?;', [patch.radius, id], `ปรับขนาดเกาะ`)
            }
          }}
          onDeleteEntity={async (sel) => {
            await commitUiMutation(`DELETE FROM ${sel.table} WHERE id = ?;`, [sel.id], `ลบ ${sel.table} #${sel.id}`)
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
            notify('ลบโคมเยี่ยมเยียนแล้ว')
          }}
        />
      )}

      {/* Bottom Build Dock */}
      {isBuilderMode && (
        <BuildDock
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
            const res = await commitUiMutation(
              'INSERT INTO islands (name, altitude, district, radius, seed) VALUES (?, ?, ?, ?, ?);',
              [`Sky Isle ${idx}`, 1190 + (idx % 5) * 12, 'Outpost', 4.6, 100 + idx * 71],
              `เสกเกาะลอยฟ้าใหม่ Sky Isle ${idx}`,
            )
            if (res?.lastInsertId) sceneRef.current?.focusEntity('islands', res.lastInsertId)
            notify('เกาะลอยฟ้าใหม่โผล่ขึ้นจากทะเลเมฆแล้ว!')
          }}
          onConnectRoute={async () => {
            if (!snapshot || snapshot.islands.length < 2) return
            const first = snapshot.islands[0].id
            const last = snapshot.islands[snapshot.islands.length - 1].id
            await commitUiMutation(
              'INSERT INTO routes (from_island_id, to_island_id, route_type) VALUES (?, ?, ?);',
              [first, last, 'lantern path'],
              `เชื่อมเส้นทางระหว่างเกาะ #${first} → #${last}`,
            )
            notify('เชื่อมเส้นทางแสงตะเกียงระหว่างเกาะแล้ว!')
          }}
        />
      )}

      {/* Visitor Bar (/visit/:slug) */}
      {isVisitorMode && publishedWorld && (
        <div className="visitor-bar glass-strong">
          <div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--warm)', letterSpacing: '0.16em' }}>
              {publishedWorld.crown_rank ? `👑 TOP #${publishedWorld.crown_rank} · ` : ''}
              VISITING @{publishedWorld.owner_username} · {publishedWorld.elo_rating} ELO · {publishedWorld.visit_count} VISITS
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-soft)' }}>
              โคมลอยเยี่ยมเยียน {guestLanterns.length} ดวง (คลิกที่โคมลอยบนฟ้าเพื่ออ่านข้อความ)
            </div>
          </div>

          <button className="pill-btn primary" onClick={() => setLanternModalOpen(true)}>
            <Flame size={14} /> ปล่อยโคมลอยอวยพร
          </button>

          {actionLog.length > 0 && (
            <button className="pill-btn" onClick={startTimeLapse}>
              <History size={14} /> ดู Time-Lapse
            </button>
          )}

          <button className="pill-btn" onClick={() => navigateTo('/sky')}>
            <Globe size={14} /> กลับทะเลเมฆรวม
          </button>

          {isOwnerOfPublished ? (
            <button className="pill-btn" onClick={() => navigateTo(`/build/${publishedWorld.slug}`)}>
              กลับไปแก้ไขเกาะนี้
            </button>
          ) : (
            <button className="pill-btn" onClick={() => navigateTo('/build')}>
              <Sparkles size={14} /> สร้างเกาะของตัวเอง
            </button>
          )}
        </div>
      )}

      {/* Modals (Phase 1 + Phase 2) */}
      <AuthShareModal
        open={authModalOpen}
        repoMode={repo.mode}
        session={session}
        currentTitle={snapshot?.meta.title ?? 'My Sky Castle'}
        currentWorld={publishedWorld}
        onClose={() => setAuthModalOpen(false)}
        onGoogleLogin={async () => {
          const s = await repo.signInWithGoogle()
          if (s) {
            setSession(s)
            notify(`ยินดีต้อนรับ @${s.profile.username}! (✨ ${s.profile.stardust} Stardust)`)
          }
        }}
        onEmailLogin={async (email, password) => {
          const s = await repo.signInWithEmail(email, password)
          setSession(s)
          notify(`เข้าสู่ระบบสำเร็จ @${s.profile.username}`)
        }}
        onEmailSignUp={async (email, password, username, displayName) => {
          const s = await repo.signUpWithEmail(email, password, username, displayName)
          setSession(s)
          notify(`สร้างบัญชี @${s.profile.username} สำเร็จ! รับ 120 ✨ Stardust`)
        }}
        onSignOut={async () => {
          await repo.signOut()
          setSession(null)
          notify('ออกจากระบบแล้ว')
        }}
        onPublish={async ({ title, slug, isPublic }) => {
          if (!snapshot) throw new Error('ยังไม่มีข้อมูลเกาะ')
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
          notify('บันทึกและสร้างลิงก์แชร์สำเร็จ! ✨')
          return saved
        }}
        onOpenVisit={(slug) => navigateTo(`/visit/${slug}`)}
      />

      <GuestLanternModal
        open={lanternModalOpen}
        worldTitle={publishedWorld?.title ?? ''}
        defaultName={session?.profile.display_name ?? ''}
        onClose={() => setLanternModalOpen(false)}
        onSubmit={async (input) => {
          if (!publishedWorld) return
          const created = await repo.releaseGuestLantern(publishedWorld.id, input)
          const next = [created, ...guestLanterns]
          setGuestLanterns(next)
          sceneRef.current?.syncGuestLanterns(next, true)
          notify('โคมลอยของคุณลอยขึ้นสู่ท้องฟ้าแล้ว! 🏮')
        }}
      />

      <CaptureModal
        open={captureModalOpen}
        title={snapshot?.meta.title ?? 'Castle Above Clouds'}
        author={publishedWorld?.owner_username ?? session?.profile.username ?? 'sky_architect'}
        weather={snapshot?.meta.weather ?? 'moonlit'}
        altitude={stats.maxAltitude}
        shareUrl={publishedWorld ? `${window.location.origin}/visit/${publishedWorld.slug}` : undefined}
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

      <ExploreModal
        open={exploreOpen}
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

      <TemplateModal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        onPickTemplate={handlePickTemplate}
      />

      {/* Phase 2 Modals: Weekly Arena, Stardust Shop & Admin Panel */}
      <ArenaModal
        open={arenaOpen}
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
          if (!snapshot || !session) throw new Error('กรุณาเข้าสู่ระบบก่อน')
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
              ? `ส่ง "${world.title}" เข้าประกวดแล้ว! ได้รับ +${stardustAwarded} ✨ Stardust`
              : `อัปเดตผลงาน "${world.title}" ในรอบแข่งขันแล้ว!`,
          )
        }}
        onBuildForChallenge={(ch) => {
          setChallengeBuildMode(ch)
          navigateTo('/build')
          notify(`เปิดโหมดงบแข่งขัน: ${ch.thai_title}`)
        }}
        onEnterDuel={() => navigateTo('/duel')}
        onVisitWorld={(slug) => navigateTo(`/visit/${slug}`)}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <ShopModal
        open={shopOpen}
        session={session}
        onClose={() => {
          setShopOpen(false)
          if (route.kind === 'shop') navigateTo('/build')
        }}
        onUnlock={async (itemKey) => {
          await repo.unlockCosmetic(itemKey)
          const fresh = await repo.getSession()
          if (fresh) setSession(fresh)
          notify('ปลดล็อกของแต่งระดับตำนานเรียบร้อย! ✨')
        }}
        onEquipItem={handleEquipShopItem}
        onEnterDuel={() => navigateTo('/duel')}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <AdminPanelModal
        open={adminOpen}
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
                notify(updated?.profile.is_admin ? 'เปิดสิทธิ์ Dev Admin แล้ว' : 'ปิดสิทธิ์ Dev Admin แล้ว')
              }
            : undefined
        }
        onCreateChallenge={async (input) => {
          const created = await repo.createChallenge(input)
          await refreshChallengesData()
          notify(`เปิดรอบแข่งขันใหม่ "${created.thai_title}" แล้ว!`)
        }}
        onUpdateStatus={async (id, status) => {
          await repo.updateChallengeStatus(id, status)
          await refreshChallengesData()
          notify(`เปลี่ยนสถานะรอบแข่งเป็น ${status.toUpperCase()} แล้ว`)
        }}
        onFinalize={async (id) => {
          const { top3 } = await repo.finalizeChallenge(id)
          await refreshChallengesData()
          await refreshSharedSkyData()
          const fresh = await repo.getSession()
          if (fresh) setSession(fresh)
          notify(`ประกาศผลแล้ว! แชมป์อันดับ #1: ${top3[0]?.world.title ?? '—'} 👑`)
        }}
        onToggleWorldPublic={async (wid, nextPub) => {
          await repo.toggleWorldVisibility(wid, nextPub)
          setExploreWorlds(await repo.listPublicWorlds('elo'))
          notify(nextPub ? 'เปิดเกาะเป็นสาธารณะแล้ว' : 'ซ่อนเกาะจากทะเลเมฆรวมแล้ว')
        }}
      />

      {toast && <div className={`toast glass-strong ${toast.err ? 'err' : ''}`}>{toast.text}</div>}
    </>
  )
}
