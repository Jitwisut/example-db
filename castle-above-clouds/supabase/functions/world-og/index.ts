// Supabase Edge Function: Dynamic Open Graph Preview HTML for /visit/:slug & 3D Gift Islands
// Point social link crawlers (LINE, Facebook, X, Discord) at /functions/v1/world-og?slug=<slug>

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url)
  const slug = (url.searchParams.get('slug') ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40)
  const appOrigin = (Deno.env.get('PUBLIC_APP_URL') ?? 'https://castle-above-clouds.app').replace(/\/+$/, '')
  const supaUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')

  if (!slug || !supaUrl || !anonKey) {
    return Response.redirect(appOrigin, 302)
  }

  try {
    const res = await fetch(
      `${supaUrl}/rest/v1/worlds?slug=eq.${encodeURIComponent(slug)}&is_public=eq.true&select=title,weather,elo_rating,thumbnail_url,gift_meta,profiles(username,display_name)`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } },
    )
    const rows = (await res.json()) as Array<{
      title: string
      weather: string
      elo_rating: number
      thumbnail_url?: string | null
      gift_meta?: { recipientName?: string; occasion?: string; note?: string } | null
      profiles?: { username?: string; display_name?: string } | null
    }>
    const w = rows[0]
    if (!w) return Response.redirect(appOrigin, 302)

    const author = w.profiles?.username ? `@${w.profiles.username}` : 'Sky Architect'
    const giftPrefix = w.gift_meta?.recipientName ? `🎁 สำหรับ ${w.gift_meta.recipientName} — ` : ''
    const ogTitle = escapeHtml(`${giftPrefix}${w.title} · Castle Above Clouds`)
    const ogDesc = escapeHtml(
      w.gift_meta?.note ||
        `บินชมปราสาทลอยฟ้า 3D ของ ${author} (เรตติ้ง ${w.elo_rating} Elo) และปล่อยโคมอวยพรขึ้นสู่ท้องฟ้า`,
    )
    const targetUrl = `${appOrigin}/visit/${encodeURIComponent(slug)}`
    const ogImage = w.thumbnail_url ? escapeHtml(w.thumbnail_url) : `${appOrigin}/og-default.jpg`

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

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    })
  } catch {
    return Response.redirect(`${appOrigin}/visit/${encodeURIComponent(slug)}`, 302)
  }
})
