// Supabase Edge Function: Dynamic Open Graph Preview HTML for /visit/:slug & 3D Gift Islands
// Point social link crawlers (LINE, Facebook, X, Discord) at /functions/v1/world-og?slug=<slug>

const SLUG_RE = /^[a-z0-9-]{3,40}$/

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function isTrustedThumbnailUrl(raw: unknown, supaUrl: string): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512 || /[\s"'<>()]/.test(trimmed)) return false
  const expectedPrefix = `${supaUrl}/storage/v1/object/public/world-thumbnails/`
  return trimmed.startsWith(expectedPrefix)
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { ...SECURITY_HEADERS, Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const appOriginRaw = Deno.env.get('PUBLIC_APP_URL')?.trim().replace(/\/+$/, '') ?? ''
  const supaUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!appOriginRaw || !/^https?:\/\//i.test(appOriginRaw) || !supaUrl || !anonKey) {
    return new Response('Service not configured', {
      status: 503,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const url = new URL(req.url)
  const slug = (url.searchParams.get('slug') ?? '').trim().toLowerCase()
  if (!SLUG_RE.test(slug)) {
    return new Response(req.method === 'HEAD' ? null : 'Invalid island link', {
      status: 404,
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
      },
    })
  }

  try {
    const res = await fetch(
      `${supaUrl}/rest/v1/worlds?slug=eq.${encodeURIComponent(slug)}&is_public=eq.true&select=title,weather,elo_rating,thumbnail_url,gift_meta,profiles(username,display_name)`,
      {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
        signal: AbortSignal.timeout(4000),
      },
    )
    if (!res.ok) {
      return new Response(req.method === 'HEAD' ? null : 'Island preview unavailable', {
        status: 502,
        headers: {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      })
    }

    const rows = (await res.json()) as Array<{
      title?: unknown
      weather?: unknown
      elo_rating?: unknown
      thumbnail_url?: unknown
      gift_meta?: { recipientName?: unknown; occasion?: unknown; note?: unknown } | null
      profiles?: { username?: unknown; display_name?: unknown } | null
    }>
    const w = Array.isArray(rows) ? rows[0] : undefined
    if (!w) {
      return new Response(req.method === 'HEAD' ? null : 'Island not found', {
        status: 404,
        headers: {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        },
      })
    }

    const title = typeof w.title === 'string' && w.title.trim() ? w.title.trim().slice(0, 60) : 'Castle Above Clouds'
    const elo = typeof w.elo_rating === 'number' && Number.isFinite(w.elo_rating) ? Math.round(w.elo_rating) : 1200
    const username =
      typeof w.profiles?.username === 'string' && w.profiles.username.trim()
        ? w.profiles.username.trim().slice(0, 32)
        : ''
    const author = username ? `@${username}` : 'Sky Architect'
    const recipient =
      typeof w.gift_meta?.recipientName === 'string' ? w.gift_meta.recipientName.trim().slice(0, 48) : ''
    const giftNote = typeof w.gift_meta?.note === 'string' ? w.gift_meta.note.trim().slice(0, 180) : ''

    const giftPrefix = recipient ? `🎁 สำหรับ ${recipient} — ` : ''
    const ogTitle = escapeHtml(`${giftPrefix}${title} · Castle Above Clouds`)
    const ogDesc = escapeHtml(
      giftNote || `บินชมปราสาทลอยฟ้า 3D ของ ${author} (เรตติ้ง ${elo} Elo) และปล่อยโคมอวยพรขึ้นสู่ท้องฟ้า`,
    )
    const targetUrl = `${appOriginRaw}/visit/${encodeURIComponent(slug)}`
    const safeOgImage = isTrustedThumbnailUrl(w.thumbnail_url, supaUrl)
      ? w.thumbnail_url.trim()
      : `${appOriginRaw}/og-default.jpg`
    const ogImage = escapeHtml(safeOgImage)

    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${ogTitle}</title>
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${ogTitle}" />
  <meta property="og:description" content="${ogDesc}" />
  <meta property="og:url" content="${escapeHtml(targetUrl)}" />
  <meta property="og:image" content="${ogImage}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${ogTitle}" />
  <meta name="twitter:description" content="${ogDesc}" />
  <meta name="twitter:image" content="${ogImage}" />
  <meta http-equiv="refresh" content="0;url=${escapeHtml(targetUrl)}" />
</head>
<body><a href="${escapeHtml(targetUrl)}">${ogTitle}</a></body>
</html>`

    return new Response(req.method === 'HEAD' ? null : html, {
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    })
  } catch (err) {
    console.error('[world-og] preview error:', err)
    return new Response(req.method === 'HEAD' ? null : 'Island preview temporarily unavailable', {
      status: 502,
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  }
})
