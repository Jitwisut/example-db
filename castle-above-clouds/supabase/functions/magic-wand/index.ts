// Supabase Edge Function: Tier 2 Gemini API Proxy for AI-to-SQL Magic Wand
// Deploy with:
//   supabase secrets set GEMINI_API_KEY="your-key"
//   supabase secrets set ALLOWED_ORIGINS="https://your-domain.example"
//   supabase functions deploy magic-wand
// Enable on frontend with VITE_ENABLE_GEMINI_WAND=true
//
// Security controls (CAC-029):
// - Strict CORS origin allowlist (no wildcard '*')
// - Requires a signed-in Supabase user JWT (rejects anon key / missing auth)
// - Atomic per-user rate limiting (5/min, 30/day) + authoritative unlocked_items
//   lookup via public.reserve_magic_wand_attempt() in Postgres
// - Bounded request body + post-generation SQL safety & cosmetic-unlock checks

const DEFAULT_DEV_ORIGINS = ['http://localhost:5180', 'http://127.0.0.1:5180']
const MAX_BODY_BYTES = 8192

const FORBIDDEN_SQL =
  /\b(drop|alter|attach|detach|pragma|vacuum|create|reindex|load_extension|sqlite_master|sqlite_schema)\b/i

const ALLOWED_TABLES = new Set([
  'world_meta',
  'islands',
  'buildings',
  'decorations',
  'residents',
  'lanterns',
  'routes',
])

const LOCKED_COSMETIC_LITERALS: Record<string, string> = {
  floating_obelisk: 'decor:floating_obelisk',
  'decor:floating_obelisk': 'decor:floating_obelisk',
  rune_ring: 'decor:rune_ring',
  'decor:rune_ring': 'decor:rune_ring',
  sky_beacon: 'decor:sky_beacon',
  'decor:sky_beacon': 'decor:sky_beacon',
  sky_dragon: 'decor:sky_dragon',
  'decor:sky_dragon': 'decor:sky_dragon',
  crystal: 'roof:crystal',
  'roof:crystal': 'roof:crystal',
  aurora_roof: 'roof:aurora_roof',
  'roof:aurora_roof': 'roof:aurora_roof',
  eclipse: 'weather:eclipse',
  'weather:eclipse': 'weather:eclipse',
}

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS')?.trim()
  if (!raw) return DEFAULT_DEV_ORIGINS
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return true // non-browser / same-origin server call without Origin header
  const clean = origin.replace(/\/+$/, '')
  return getAllowedOrigins().includes(clean)
}

function validateGeneratedSql(rawSql: string, unlockedItems: readonly string[]): string | null {
  const sql = rawSql.trim()
  if (!sql) return 'Empty SQL output'
  const scrubbed = sql.replace(/'(?:''|[^'])*'/g, "''")
  if (FORBIDDEN_SQL.test(scrubbed)) return 'Rejected unsafe SQL from model'

  const stmts = sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  if (stmts.length === 0 || stmts.length > 20) {
    return 'Statement count out of bounds'
  }

  for (const stmt of stmts) {
    const cleanStmt = stmt.replace(/'(?:''|[^'])*'/g, "''").trim()
    if (!/^(?:insert|update|delete|select|with)\b/i.test(cleanStmt)) {
      return 'Only DML statements are permitted'
    }
    const matches = cleanStmt.matchAll(
      /\b(?:into|update(?:\s+or\s+\w+)?|from|join)\s+["`[]?([a-z_][a-z0-9_]*)["`\]]?/gi,
    )
    for (const m of matches) {
      if (!ALLOWED_TABLES.has(m[1].toLowerCase())) {
        return `Disallowed table: ${m[1]}`
      }
    }
  }

  const unlockedSet = new Set(unlockedItems)
  const litRe = /'((?:''|[^'])*)'/g
  let match: RegExpExecArray | null
  while ((match = litRe.exec(sql)) !== null) {
    const val = match[1].replace(/''/g, "'").trim().toLowerCase()
    const lockedKey = LOCKED_COSMETIC_LITERALS[val]
    if (lockedKey && !unlockedSet.has(lockedKey)) {
      return `Locked cosmetic item: ${lockedKey}`
    }
  }
  return null
}

const SYSTEM_PROMPT = `You are the SQL Spell Weaver for "Castle Above Clouds", a 3D floating-castle SQLite game.
Convert the user's natural-language request (Thai or English) into safe SQLite DML statements.

ALLOWED TABLES ONLY:
- world_meta (key TEXT PRIMARY KEY, value TEXT) -- key 'weather' accepts: moonlit, dawn, sunset, storm, aurora, snow, eclipse
- islands (id, name, altitude [900..2000], district, radius [2..12], x, z, seed)
- buildings (id, island_id, name, type, roof_color, occupied, x, z, rot_y, scale [0.5..2.0])
  valid building types: keep, tower, hall, cottage, house, barn, stall, observatory, windmill, gatehouse, wall
  valid roof_color: red, green, slate, brown, cream, blue, purple, gold, pink, cyan, crystal, aurora_roof
- decorations (id, island_id, kind, color, x, z, y_offset, rot_y, scale [0.4..2.5])
  valid kinds: waterfall, sakura_tree, glow_tree, crystal_cluster, flower_garden, pine_tree, banner_pole, torch_brazier, arch_gate, statue, magic_fountain, bridge_arch, airship, hot_air_balloon, birds, fireflies, sky_dragon, sky_beacon, rune_ring, floating_obelisk
- residents (id, building_id, name, occupation, age)
- lanterns (id, building_id, island_id, brightness [0..1], active [0|1], color, x, z)
- routes (id, from_island_id, to_island_id, route_type)

RULES:
1. Emit ONLY safe INSERT / UPDATE / DELETE statements (max 20 statements). Never emit DROP, ALTER, CREATE, PRAGMA, ATTACH, or VACUUM.
2. Keep (x, z) inside the main island radius provided in context (distance <= radius * 0.85 for ground items).
3. Respect unlockedItems: only use crystal/aurora_roof/eclipse/sky_dragon/sky_beacon/rune_ring/floating_obelisk if present in unlockedItems.
4. Reply strictly in JSON matching: {"sql": "...", "explanation": "short Thai explanation", "summary": "short label"}.`

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin')
  if (!isOriginAllowed(origin)) {
    return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
    })
  }
  const corsHeaders = buildCorsHeaders(origin)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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

  // Enforce bounded request payload before parsing JSON
  const contentLength = Number(req.headers.get('content-length') ?? 0)
  if (contentLength > MAX_BODY_BYTES) {
    return new Response(JSON.stringify({ ok: false, error: 'Request body too large' }), {
      status: 413,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  try {
    const rawBody = await req.text()
    if (rawBody.length > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: 'Request body too large' }), {
        status: 413,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = JSON.parse(rawBody) as {
      prompt?: unknown
      context?: {
        weather?: unknown
        mainIsland?: { id?: unknown; radius?: unknown } | null
        counts?: Record<string, unknown>
      }
    }
    const prompt = String(body?.prompt ?? '').trim().slice(0, 400)
    if (!prompt) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing prompt' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Verify JWT, consume per-user rate-limit quota, and fetch authoritative unlocked_items from Postgres
    const quotaRes = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_magic_wand_attempt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: '{}',
    })
    if (!quotaRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Authentication required' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const quota = (await quotaRes.json()) as {
      usage_id: number
      allowed?: boolean
      reason?: string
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

    const authoritativeUnlocks = Array.isArray(quota.unlocked_items) ? quota.unlocked_items : []
    const safeContext = {
      weather: typeof body?.context?.weather === 'string' ? body.context.weather.slice(0, 24) : 'moonlit',
      mainIsland: body?.context?.mainIsland
        ? {
            id: Number(body.context.mainIsland.id) || 1,
            radius: Math.max(2, Math.min(12, Number(body.context.mainIsland.radius) || 6.2)),
          }
        : null,
      counts: {
        buildings: Math.max(0, Math.min(200, Number(body?.context?.counts?.buildings) || 0)),
        decorations: Math.max(0, Math.min(200, Number(body?.context?.counts?.decorations) || 0)),
        lanterns: Math.max(0, Math.min(200, Number(body?.context?.counts?.lanterns) || 0)),
        residents: Math.max(0, Math.min(200, Number(body?.context?.counts?.residents) || 0)),
      },
    }

    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash'
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`
    const userMessage = JSON.stringify({
      prompt,
      unlockedItems: authoritativeUnlocks,
      context: safeContext,
    })

    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      }),
    })

    if (!upstream.ok) {
      return new Response(JSON.stringify({ ok: false, error: `Gemini error ${upstream.status}` }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const json = await upstream.json()
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) {
      return new Response(JSON.stringify({ ok: false, error: 'Empty AI response' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const parsed = JSON.parse(text) as { sql?: string; explanation?: string; summary?: string }
    const sql = String(parsed.sql ?? '').trim()
    const sqlErr = validateGeneratedSql(sql, authoritativeUnlocks)
    if (sqlErr) {
      return new Response(JSON.stringify({ ok: false, error: sqlErr }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const settlement = await fetch(supabaseUrl + '/rest/v1/rpc/settle_magic_wand_attempt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: serviceKey, Authorization: 'Bearer ' + serviceKey },
      body: JSON.stringify({ p_usage_id: quota.usage_id }),
    })
    if (!settlement.ok) throw new Error('Could not settle AI request')
    if (!(await settlement.json())) {
      return Response.json({ ok: false, error: 'ai_credits_exhausted' }, { status: 429, headers: corsHeaders })
    }
    return new Response(
      JSON.stringify({
        ok: true,
        sql,
        explanation: String(parsed.explanation ?? 'ร่ายคาถาด้วย Gemini AI'),
        summary: String(parsed.summary ?? 'Magic Wand AI'),
        remainingToday: quota.remaining_today,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  }
})
