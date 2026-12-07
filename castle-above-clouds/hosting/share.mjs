// Serve the preview on the app's origin with an HTML content type for link crawlers.
const SLUG_RE = /^[a-z0-9-]{3,40}$/

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

function isAllowedSupabaseOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false
  try {
    const u = new URL(raw.trim())
    if (u.protocol === 'https:') return true
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true
    return false
  } catch {
    return false
  }
}

export async function sharePreview(request, supabaseUrl) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { ...SECURITY_HEADERS, Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const url = new URL(request.url)
  const slug = (url.searchParams.get('slug') ?? '').trim().toLowerCase()
  if (!SLUG_RE.test(slug)) {
    return new Response(request.method === 'HEAD' ? null : 'Invalid island link', {
      status: 404,
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
      },
    })
  }

  const visit = new URL('/visit/' + encodeURIComponent(slug), url.origin)
  if (!isAllowedSupabaseOrigin(supabaseUrl)) {
    return Response.redirect(visit, 302)
  }

  try {
    const upstream = new URL('/functions/v1/world-og', supabaseUrl)
    upstream.searchParams.set('slug', slug)
    const response = await fetch(upstream, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(4000),
    })
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (response.status !== 200 || !contentType.includes('text/html')) {
      return Response.redirect(visit, 302)
    }
    return new Response(request.method === 'HEAD' ? null : response.body, {
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    })
  } catch {
    return Response.redirect(visit, 302)
  }
}
