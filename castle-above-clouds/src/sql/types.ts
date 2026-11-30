export type WeatherPreset = 'moonlit' | 'dawn' | 'sunset' | 'storm' | 'aurora' | 'snow'

export type BuildingType =
  | 'keep'
  | 'tower'
  | 'hall'
  | 'cottage'
  | 'house'
  | 'barn'
  | 'stall'
  | 'observatory'
  | 'windmill'
  | 'gatehouse'
  | 'wall'

export type DecorationKind =
  | 'waterfall'
  | 'sakura_tree'
  | 'glow_tree'
  | 'crystal_cluster'
  | 'flower_garden'
  | 'pine_tree'
  | 'banner_pole'
  | 'torch_brazier'
  | 'arch_gate'
  | 'statue'
  | 'magic_fountain'
  | 'bridge_arch'
  | 'airship'
  | 'hot_air_balloon'
  | 'birds'
  | 'fireflies'

export type TemplateId = 'starter_keep' | 'classic_clouds' | 'blank_isle'

export type MappedTable = 'islands' | 'buildings' | 'decorations' | 'residents' | 'lanterns' | 'routes'

export interface IslandRow {
  id: number
  name: string
  altitude: number
  district: string
  radius: number
  x: number | null
  z: number | null
  seed: number
}

export interface BuildingRow {
  id: number
  island_id: number
  name: string
  type: string
  roof_color: string
  occupied: number
  x: number | null
  z: number | null
  rot_y: number
  scale: number
}

export interface DecorationRow {
  id: number
  island_id: number
  kind: string
  color: string
  x: number | null
  z: number | null
  y_offset: number
  rot_y: number
  scale: number
}

export interface ResidentRow {
  id: number
  building_id: number
  name: string
  occupation: string
  age: number
}

export interface LanternRow {
  id: number
  building_id: number | null
  island_id: number | null
  brightness: number
  active: number
  color: string
  x: number | null
  z: number | null
}

export interface RouteRow {
  id: number
  from_island_id: number
  to_island_id: number
  route_type: string
}

export interface ActionLogRow {
  seq: number
  ts: number
  source: 'ui' | 'sql' | 'seed'
  summary: string
  sql_text: string
}

export interface WorldMeta {
  title: string
  weather: WeatherPreset
  template: TemplateId
  description: string
}

export interface WorldSnapshot {
  meta: WorldMeta
  islands: IslandRow[]
  buildings: BuildingRow[]
  decorations: DecorationRow[]
  residents: ResidentRow[]
  lanterns: LanternRow[]
  routes: RouteRow[]
}

export interface WorldStats {
  islands: number
  buildings: number
  decorations: number
  residents: number
  lanterns: number
  routes: number
  maxAltitude: number
}

export interface GuestLantern {
  id: string
  world_id: string
  author_name: string
  author_user_id?: string | null
  message: string
  color: string
  orbit_angle: number
  orbit_height: number
  created_at: string
}

export interface Profile {
  id: string
  username: string
  display_name: string
  avatar_url?: string | null
  created_at: string
}

export interface PublishedWorld {
  id: string
  owner_id: string
  owner_username: string
  owner_display_name: string
  slug: string
  title: string
  weather: WeatherPreset
  snapshot: WorldSnapshot
  action_log: ActionLogRow[]
  stats: WorldStats
  thumbnail_data_url?: string | null
  is_public: boolean
  visit_count: number
  created_at: string
  updated_at: string
}

export type SqlParam = string | number | null

export interface StatementResult {
  sql: string
  columns: string[]
  rows: (string | number | null)[][]
  truncated?: boolean
  changes?: number
  write?: boolean
}

export interface RunResult {
  ok: boolean
  results: StatementResult[]
  error?: string
  inTransaction: boolean
  ms: number
}

export interface QueryResult {
  ok: boolean
  columns: string[]
  rows: (string | number | null)[][]
  error?: string
}

export interface TableColumnInfo {
  name: string
  type: string
  notNull: boolean
  pk: boolean
  fk?: { table: string; to: string }
}

export interface TableSchemaInfo {
  name: MappedTable
  rowCount: number
  columns: TableColumnInfo[]
}

export interface EntitySelection {
  table: MappedTable
  id: number
}

export type PlacementCategory = 'building' | 'decoration' | 'lantern'

export interface PlacementSpec {
  category: PlacementCategory
  kind: string // BuildingType | DecorationKind | 'lantern'
  label: string
  thaiLabel: string
  defaultColor: string
  defaultScale: number
  edgeSnap?: boolean // e.g., waterfall snaps to island rim
  airborne?: boolean // e.g., airship / hot_air_balloon / birds
}
