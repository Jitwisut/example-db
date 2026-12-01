// Supabase Edge Function: Optional Tier 2 Gemini API Proxy for AI-to-SQL Magic Wand
// Deploy with:
//   supabase secrets set GEMINI_API_KEY="your-key"
//   supabase functions deploy magic-wand
// Enable on frontend with VITE_ENABLE_GEMINI_WAND=true

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const FORBIDDEN_SQL =
  /\b(drop|alter|attach|detach|pragma|vacuum|create|reindex|load_extension|sqlite_master|sqlite_schema)\b/i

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
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  }

  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) {
    return new Response(JSON.stringify({ ok: false, error: 'GEMINI_API_KEY is not configured' }), {
      status: 503,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  }

  try {
    const body = await req.json()
    const prompt = String(body?.prompt ?? '').trim().slice(0, 400)
    if (!prompt) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing prompt' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash'
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`
    const userMessage = JSON.stringify({
      prompt,
      unlockedItems: Array.isArray(body?.unlockedItems) ? body.unlockedItems : [],
      context: body?.context ?? {},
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
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const json = await upstream.json()
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) {
      return new Response(JSON.stringify({ ok: false, error: 'Empty AI response' }), {
        status: 502,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const parsed = JSON.parse(text) as { sql?: string; explanation?: string; summary?: string }
    const sql = String(parsed.sql ?? '').trim()
    if (!sql || FORBIDDEN_SQL.test(sql)) {
      return new Response(JSON.stringify({ ok: false, error: 'Rejected unsafe SQL from model' }), {
        status: 422,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    return new Response(
      JSON.stringify({
        ok: true,
        sql,
        explanation: String(parsed.explanation ?? 'ร่ายคาถาด้วย Gemini AI'),
        summary: String(parsed.summary ?? 'Magic Wand AI'),
      }),
      { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } },
    )
  }
})
