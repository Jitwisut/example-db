// Supabase Edge Function: Tier 2 Gemini API Proxy for AI-to-SQL Magic Wand
// Deploy with:
//   supabase secrets set GEMINI_API_KEY="your-key"
//   supabase secrets set ALLOWED_ORIGINS="https://your-domain.example"
//   supabase functions deploy magic-wand
// Enable on frontend with VITE_ENABLE_GEMINI_WAND=true

const DEFAULT_DEV_ORIGINS = ['http://localhost:5180', 'http://127.0.0.1:5180']
const MAX_BODY_BYTES = 8192

const FORBIDDEN_SQL =
  /\b(drop|alter|attach|detach|pragma[a-z0-9_]*|vacuum|create|reindex|recursive|zeroblob|randomblob|load_extension|sqlite_[a-z0-9_]*|world_pins|world_triggers|action_log)\b|\|\||\b(?:char|unicode|hex|unhex|concat|concat_ws|printf|format|replace|substr|substring|trim|ltrim|rtrim|json[a-z0-9_]*)\s*\(|(?:^|[^a-z0-9_])[xX]'/i

const ALLOWED_TABLES = new Set([
  'world_meta',
  'islands',
  'buildings',
  'decorations',
  'residents',
  'lanterns',
  'routes',
])

const ALLOWED_WEATHERS = new Set(['moonlit', 'dawn', 'sunset', 'storm', 'aurora', 'snow', 'eclipse'])

// Full sync with STARDUST_SHOP (Stardust + Astral Gems cosmetics)
// Array values resolve ambiguous short literals like 'crystal' (roof:crystal vs biome:crystal)
const LOCKED_COSMETIC_LITERALS: Record<string, string[]> = {
  floating_obelisk: ['decor:floating_obelisk'],
  'decor:floating_obelisk': ['decor:floating_obelisk'],
  rune_ring: ['decor:rune_ring'],
  'decor:rune_ring': ['decor:rune_ring'],
  sky_beacon: ['decor:sky_beacon'],
  'decor:sky_beacon': ['decor:sky_beacon'],
  sky_dragon: ['decor:sky_dragon'],
  'decor:sky_dragon': ['decor:sky_dragon'],
  star_orrery: ['decor:star_orrery'],
  'decor:star_orrery': ['decor:star_orrery'],
  sky_phoenix: ['decor:sky_phoenix'],
  'decor:sky_phoenix': ['decor:sky_phoenix'],
  astral_whale: ['decor:astral_whale'],
  'decor:astral_whale': ['decor:astral_whale'],
  crystal: ['roof:crystal', 'biome:crystal'],
  'roof:crystal': ['roof:crystal'],
  'biome:crystal': ['biome:crystal'],
  aurora_roof: ['roof:aurora_roof'],
  'roof:aurora_roof': ['roof:aurora_roof'],
  eclipse: ['weather:eclipse'],
  'weather:eclipse': ['weather:eclipse'],
  sakura: ['biome:sakura'],
  'biome:sakura': ['biome:sakura'],
  glacier: ['biome:glacier'],
  'biome:glacier': ['biome:glacier'],
  obsidian: ['biome:obsidian'],
  'biome:obsidian': ['biome:obsidian'],
}

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS')?.trim()
  if (raw) {
    return raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => /^https?:\/\//i.test(o))
  }
  const pubUrl = Deno.env.get('PUBLIC_APP_URL')?.trim().replace(/\/+$/, '')
  if (pubUrl && /^https?:\/\//i.test(pubUrl)) return [pubUrl]
  if (Deno.env.get('ALLOW_DEV_ORIGINS') === 'true') return DEFAULT_DEV_ORIGINS
  return []
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  if (origin) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

async function readBoundedText(req: Request, maxBytes: number): Promise<string | null> {
  const cl = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(cl) && cl > maxBytes) return null
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

/**
 * SQLite-aware statement splitter & string/comment scrubber.
 * Collects decoded string literals directly during lexing (comments cannot desync quotes),
 * ignores comment-only trailing segments, and rejects quoted identifiers (", `, [).
 */
function splitAndScrubSql(sql: string): {
  statements: Array<{ scrubbed: string; literals: string[] }>
  error?: string
} {
  const statements: Array<{ scrubbed: string; literals: string[] }> = []
  let scrubbedBuf = ''
  let literals: string[] = []
  let i = 0
  const n = sql.length

  while (i < n) {
    const ch = sql[i]
    const next = sql[i + 1]

    // Line comment --
    if (ch === '-' && next === '-') {
      scrubbedBuf += ' '
      i += 2
      while (i < n && sql[i] !== '\n') {
        i++
      }
      continue
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      scrubbedBuf += ' '
      i += 2
      let closed = false
      while (i < n) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          i += 2
          closed = true
          break
        }
        i++
      }
      if (!closed) return { statements: [], error: 'Unterminated block comment' }
      continue
    }

    // Single-quoted string literal (also catches hex blob X'...' via scrubbedBuf containing X'')
    if (ch === "'") {
      scrubbedBuf += "''"
      i++
      let litVal = ''
      let closed = false
      while (i < n) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            litVal += "'"
            i += 2
            continue
          }
          i++
          closed = true
          break
        }
        litVal += sql[i]
        i++
      }
      if (!closed) return { statements: [], error: 'Unterminated string literal' }
      literals.push(litVal)
      continue
    }

    // Disallow quoted identifiers in AI-generated SQL to eliminate identifier/string ambiguity
    if (ch === '"' || ch === '`' || ch === '[') {
      return { statements: [], error: 'Quoted identifiers are not allowed in generated SQL' }
    }

    if (ch === ';') {
      const s = scrubbedBuf.trim()
      if (s) statements.push({ scrubbed: s, literals })
      scrubbedBuf = ''
      literals = []
      i++
      continue
    }

    scrubbedBuf += ch
    i++
  }

  const s = scrubbedBuf.trim()
  if (s) statements.push({ scrubbed: s, literals })
  return { statements }
}

function validateGeneratedSql(rawSql: string, unlockedItems: readonly string[]): string | null {
  const sql = rawSql.trim()
  if (!sql || sql.length > 8000) return 'Empty or oversized SQL output'

  const lexed = splitAndScrubSql(sql)
  if (lexed.error) return lexed.error
  if (lexed.statements.length === 0 || lexed.statements.length > 20) {
    return 'Statement count out of bounds'
  }

  const unlockedSet = new Set(unlockedItems)

  for (const { scrubbed, literals } of lexed.statements) {
    if (FORBIDDEN_SQL.test(scrubbed)) return 'Rejected unsafe SQL from model'

    if (!/^(?:insert|update|delete|select|with)\b/i.test(scrubbed)) {
      return 'Only DML statements are permitted'
    }

    // Collect non-recursive CTE names declared in this statement (read-only targets only)
    const cteNames = new Set<string>()
    for (const m of scrubbed.matchAll(
      /(?:\bwith\b|,)\s*([a-z_][a-z0-9_]*)\s*(?:\([^)]*\))?\s+as\s+(?:(?:not\s+)?materialized\s+)?\(/gi,
    )) {
      cteNames.add(m[1].toLowerCase())
    }

    // Reject parenthesized non-subquery table references (e.g. FROM (sqlite_master))
    if (/\b(?:from|join)\s*\(\s*(?!select\b)/i.test(scrubbed)) {
      return 'Parenthesized table references are not permitted'
    }

    // Reject comma-joins in FROM clauses (table, subquery, or post-JOIN ON comma joins)
    if (
      /\bfrom\s+[a-z_][a-z0-9_]*(?:\s+(?:as\s+)?[a-z_][a-z0-9_]*)?\s*,/i.test(scrubbed) ||
      /\bfrom\s*\([^)]*\)\s*(?:(?:as\s+)?[a-z_][a-z0-9_]*\s*)?,/i.test(scrubbed)
    ) {
      return 'Comma joins are not permitted; use explicit JOIN'
    }

    // Write targets MUST be in ALLOWED_TABLES (never satisfied by CTE name poisoning)
    const writeMatches = scrubbed.matchAll(
      /\b(?:into|update(?:\s+or\s+\w+)?|delete\s+from)\s+([a-z_][a-z0-9_]*)(?:\s*\.\s*([a-z_][a-z0-9_]*))?/gi,
    )
    for (const m of writeMatches) {
      if (m[2]) return 'Schema-qualified tables are not permitted'
      const table = m[1].toLowerCase()
      if (!ALLOWED_TABLES.has(table)) {
        return `Disallowed table: ${m[1]}`
      }
    }

    const readMatches = scrubbed.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)(?:\s*\.\s*([a-z_][a-z0-9_]*))?/gi)
    for (const m of readMatches) {
      if (m[2]) return 'Schema-qualified tables are not permitted'
      const table = m[1].toLowerCase()
      if (!ALLOWED_TABLES.has(table) && !cteNames.has(table)) {
        return `Disallowed table: ${m[1]}`
      }
    }

    // Check locked cosmetic literals inside this statement with per-statement contextual disambiguation
    for (const rawVal of literals) {
      const val = rawVal.trim().toLowerCase()
      const candidateKeys = LOCKED_COSMETIC_LITERALS[val]
      if (!candidateKeys) continue
      for (const lockedKey of candidateKeys) {
        if (candidateKeys.length > 1) {
          if (lockedKey.startsWith('biome:') && !/\b(?:world_meta|biome)\b/i.test(scrubbed)) continue
          if (lockedKey.startsWith('roof:') && !/\b(?:buildings|roof_color)\b/i.test(scrubbed)) continue
        }
        if (!unlockedSet.has(lockedKey)) {
          return `Locked cosmetic item: ${lockedKey}`
        }
      }
    }
  }

  return null
}

const SYSTEM_PROMPT = `You are the SQL Spell Weaver for "Castle Above Clouds", a 3D floating-castle SQLite game.
Convert the user's natural-language request (Thai or English) into safe SQLite DML statements.

ALLOWED TABLES ONLY:
- world_meta (key TEXT PRIMARY KEY, value TEXT) -- key 'weather' accepts: moonlit, dawn, sunset, storm, aurora, snow, eclipse; key 'biome' accepts: classic, crystal, sakura, glacier, obsidian
- islands (id, name, altitude [900..2000], district, radius [2..12], x, z, seed)
- buildings (id, island_id, name, type, roof_color, occupied, x, z, rot_y, scale [0.5..2.0])
  valid building types: keep, tower, hall, cottage, house, barn, stall, observatory, windmill, gatehouse, wall, cathedral, clock_tower, wizard_tower, library, tavern, blacksmith, greenhouse, pagoda, pavilion, lighthouse, dock, bastion
  valid roof_color: red, green, slate, brown, cream, blue, purple, gold, pink, cyan, crystal, aurora_roof
- decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale [0.4..2.5])
  valid kinds: waterfall, sakura_tree, glow_tree, crystal_cluster, flower_garden, pine_tree, willow_tree, autumn_tree, bamboo_grove, giant_mushroom, cherry_pond, hedge_maze, rock_arch, banner_pole, torch_brazier, arch_gate, statue, magic_fountain, bridge_arch, stone_path, well, campfire, portal_gate, torii_gate, clock_sundial, cart_wagon, bench_lamp, airship, hot_air_balloon, birds, fireflies, butterflies, sky_lanterns, cloud_manta, sky_dragon, sky_beacon, rune_ring, floating_obelisk, star_orrery, sky_phoenix, astral_whale
- residents (id, building_id, name, occupation, age)
- lanterns (id, building_id, island_id, brightness [0..1], active [0|1], color, x, z)
- routes (id, from_island_id, to_island_id, route_type)

RULES:
1. Emit ONLY safe INSERT / UPDATE / DELETE statements (max 20 statements). Never emit DROP, ALTER, CREATE, PRAGMA, ATTACH, VACUUM, RECURSIVE, or quoted identifiers.
2. Keep (x, z) inside the main island radius provided in context (distance <= radius * 0.85 for ground items).
3. Respect unlockedItems: only use locked cosmetics (crystal/aurora_roof/eclipse/sky_dragon/sky_beacon/rune_ring/floating_obelisk/sakura/glacier/obsidian/star_orrery/sky_phoenix/astral_whale) if present in unlockedItems.
4. Reply strictly in JSON matching: {"sql": "...", "explanation": "short Thai explanation", "summary": "short label"}.`

Deno.serve(async (req: Request) => {
  const allowedOrigins = getAllowedOrigins()
  if (allowedOrigins.length === 0) {
    return new Response(JSON.stringify({ ok: false, error: 'Allowed origins not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const origin = req.headers.get('origin')
  const normalizedOrigin = origin ? origin.replace(/\/+$/, '') : null
  if (normalizedOrigin && !allowedOrigins.includes(normalizedOrigin)) {
    return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
    })
  }
  const corsHeaders = buildCorsHeaders(normalizedOrigin)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' },
    })
  }

  const apiKey = Deno.env.get('GEMINI_API_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!apiKey || !supabaseUrl || !supabaseAnonKey || !serviceKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Magic Wand service is not configured' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Require a signed-in user JWT — never accept the public anon key
  const authHeader = req.headers.get('authorization')?.trim() ?? ''
  const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  if (!token || token === supabaseAnonKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Authentication required' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const rawBody = await readBoundedText(req, MAX_BODY_BYTES)
  if (rawBody === null) {
    return new Response(JSON.stringify({ ok: false, error: 'Request body too large' }), {
      status: 413,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let body: {
    prompt?: unknown
    context?: {
      weather?: unknown
      mainIsland?: { id?: unknown; radius?: unknown } | null
      counts?: Record<string, unknown>
    }
  }
  try {
    body = JSON.parse(rawBody || '{}')
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Malformed JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 400) : ''
  if (!prompt) {
    return new Response(JSON.stringify({ ok: false, error: 'Missing prompt' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const serviceHeaders = {
    'Content-Type': 'application/json',
    apikey: serviceKey,
    Authorization: 'Bearer ' + serviceKey,
  }

  let reservedUsageId: number | null = null

  async function releaseReservedAttempt(usageId: number) {
    try {
      await fetch(`${supabaseUrl}/rest/v1/rpc/release_magic_wand_attempt`, {
        method: 'POST',
        headers: serviceHeaders,
        body: JSON.stringify({ p_usage_id: usageId }),
        signal: AbortSignal.timeout(4000),
      })
    } catch (releaseErr) {
      console.error('[magic-wand] release_magic_wand_attempt failed:', releaseErr)
    }
  }

  async function settleReservedAttempt(usageId: number): Promise<boolean> {
    const settlement = await fetch(`${supabaseUrl}/rest/v1/rpc/settle_magic_wand_attempt`, {
      method: 'POST',
      headers: serviceHeaders,
      body: JSON.stringify({ p_usage_id: usageId }),
      signal: AbortSignal.timeout(5000),
    })
    if (!settlement.ok) throw new Error('Could not settle AI request')
    return Boolean(await settlement.json())
  }

  try {
    // Verify JWT, reserve per-user rate-limit/credit quota, and fetch authoritative unlocked_items from Postgres
    const quotaRes = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_magic_wand_attempt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    })
    if (!quotaRes.ok) {
      const isAuthErr = quotaRes.status === 401 || quotaRes.status === 403
      return new Response(
        JSON.stringify({
          ok: false,
          error: isAuthErr ? 'Authentication required' : 'Quota service temporarily unavailable',
        }),
        {
          status: isAuthErr ? 401 : 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      )
    }
    const quota = (await quotaRes.json()) as {
      usage_id?: number
      allowed?: boolean
      reason?: string
      used_paid_credit?: boolean
      unlocked_items?: string[]
      remaining_today?: number
      limit_per_day?: number
    }
    if (!quota.allowed) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: quota.reason || 'rate_limited_minute',
          limitPerDay: quota.limit_per_day ?? 30,
        }),
        {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      )
    }

    reservedUsageId = typeof quota.usage_id === 'number' ? quota.usage_id : null

    const authoritativeUnlocks = Array.isArray(quota.unlocked_items) ? quota.unlocked_items : []
    const rawWeather = typeof body?.context?.weather === 'string' ? body.context.weather.trim().toLowerCase() : 'moonlit'
    const safeWeather = ALLOWED_WEATHERS.has(rawWeather) ? rawWeather : 'moonlit'
    const islandIdRaw = Number(body?.context?.mainIsland?.id)
    const radiusRaw = Number(body?.context?.mainIsland?.radius)
    const clampCount = (v: unknown) => {
      const n = Number(v)
      return Number.isFinite(n) ? Math.max(0, Math.min(200, Math.floor(n))) : 0
    }
    const safeContext = {
      weather: safeWeather,
      mainIsland: body?.context?.mainIsland
        ? {
            id: Number.isInteger(islandIdRaw) && islandIdRaw >= 1 && islandIdRaw <= 9999 ? islandIdRaw : 1,
            radius: Number.isFinite(radiusRaw) ? Math.max(2, Math.min(12, radiusRaw)) : 6.2,
          }
        : null,
      counts: {
        buildings: clampCount(body?.context?.counts?.buildings),
        decorations: clampCount(body?.context?.counts?.decorations),
        lanterns: clampCount(body?.context?.counts?.lanterns),
        residents: clampCount(body?.context?.counts?.residents),
      },
    }

    const model = (Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash').trim()
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    const userMessage = JSON.stringify({
      prompt,
      unlockedItems: authoritativeUnlocks,
      context: safeContext,
    })

    let upstream: Response
    try {
      upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userMessage }] }],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 1024,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(5500),
      })
    } catch (fetchErr) {
      console.error('[magic-wand] Gemini request failed/timed out:', fetchErr)
      if (reservedUsageId !== null) await releaseReservedAttempt(reservedUsageId)
      return new Response(JSON.stringify({ ok: false, error: 'AI service timed out' }), {
        status: 504,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (!upstream.ok) {
      console.error('[magic-wand] Gemini upstream status:', upstream.status)
      if (reservedUsageId !== null) await releaseReservedAttempt(reservedUsageId)
      return new Response(JSON.stringify({ ok: false, error: 'AI provider unavailable' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    let parsed: { sql?: unknown; explanation?: unknown; summary?: unknown }
    try {
      const json = await upstream.json()
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text
      if (typeof text !== 'string' || !text.trim()) {
        if (reservedUsageId !== null) await releaseReservedAttempt(reservedUsageId)
        return new Response(JSON.stringify({ ok: false, error: 'Empty AI response' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      parsed = JSON.parse(text)
    } catch (parseErr) {
      console.error('[magic-wand] invalid Gemini JSON output:', parseErr)
      if (reservedUsageId !== null) await releaseReservedAttempt(reservedUsageId)
      return new Response(JSON.stringify({ ok: false, error: 'Malformed AI response' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const sql = typeof parsed?.sql === 'string' ? parsed.sql.trim() : ''
    const sqlErr = validateGeneratedSql(sql, authoritativeUnlocks)
    if (sqlErr) {
      // Settle both free and paid attempts on 422 so rejected prompts still consume daily/paid quota
      if (reservedUsageId !== null) {
        try {
          await settleReservedAttempt(reservedUsageId)
        } catch (settleErr) {
          console.error('[magic-wand] failed to settle rejected attempt:', settleErr)
        }
      }
      return new Response(JSON.stringify({ ok: false, error: sqlErr }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (reservedUsageId !== null) {
      const settled = await settleReservedAttempt(reservedUsageId)
      if (!settled) {
        return Response.json({ ok: false, error: 'ai_credits_exhausted' }, { status: 429, headers: corsHeaders })
      }
    }

    const explanation =
      typeof parsed?.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim().slice(0, 240)
        : 'ร่ายคาถาด้วย Gemini AI'
    const summary =
      typeof parsed?.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 80)
        : 'Magic Wand AI'

    return new Response(
      JSON.stringify({
        ok: true,
        sql,
        explanation,
        summary,
        remainingToday: quota.remaining_today,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    console.error('[magic-wand] unexpected error:', err)
    if (reservedUsageId !== null) await releaseReservedAttempt(reservedUsageId)
    return new Response(JSON.stringify({ ok: false, error: 'Magic Wand service error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
