// Serve the preview on the app's origin with an HTML content type for link crawlers.
export async function sharePreview(request, supabaseUrl) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug') ?? ''
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return new Response('Invalid island link', { status: 404 })
  const visit = new URL('/visit/' + slug, url.origin)
  if (!supabaseUrl) return Response.redirect(visit, 302)
  try {
    const upstream = new URL('/functions/v1/world-og', supabaseUrl)
    upstream.searchParams.set('slug', slug)
    const response = await fetch(upstream, { redirect: 'manual' })
    if (response.status !== 200) return Response.redirect(visit, 302)
    return new Response(response.body, { headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    } })
  } catch {
    return Response.redirect(visit, 302)
  }
}
