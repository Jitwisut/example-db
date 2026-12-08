export type AppRoute =
  | { kind: 'home' }
  | { kind: 'build'; slug?: string }
  | { kind: 'visit_slug'; slug: string }
  | { kind: 'embed_slug'; slug: string }
  | { kind: 'visit_user'; username: string }
  | { kind: 'explore' }
  | { kind: 'sky' }
  | { kind: 'arena' }
  | { kind: 'duel' }
  | { kind: 'shop' }
  | { kind: 'market' }
  | { kind: 'season' }
  | { kind: 'admin' }
  | { kind: 'blitz'; roomCode?: string }

function decodeSingleSegment(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw)
    // Reject encoded path separators (%2F) or control chars so single-segment routes stay unambiguous
    if (!decoded || decoded.includes('/') || decoded.includes('\\') || /[\x00-\x1f]/.test(decoded)) {
      return null
    }
    return decoded
  } catch {
    return null
  }
}

export function parseRoute(pathname: string): AppRoute {
  try {
    decodeURI(pathname)
  } catch {
    return { kind: 'home' }
  }
  const normalized = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/'
  const lower = normalized.toLowerCase()
  if (lower === '/') return { kind: 'home' }
  if (lower === '/explore') return { kind: 'explore' }
  if (lower === '/sky') return { kind: 'sky' }
  if (lower === '/arena') return { kind: 'arena' }
  if (lower === '/duel') return { kind: 'duel' }
  if (lower === '/shop') return { kind: 'shop' }
  if (lower === '/market') return { kind: 'market' }
  if (lower === '/season') return { kind: 'season' }
  if (lower === '/admin') return { kind: 'admin' }
  if (lower === '/blitz') return { kind: 'blitz' }
  const blitzMatch = normalized.match(/^\/blitz\/([^/]+)$/i)
  if (blitzMatch) {
    const code = decodeSingleSegment(blitzMatch[1])
    return code ? { kind: 'blitz', roomCode: code } : { kind: 'home' }
  }
  if (lower === '/build') return { kind: 'build' }
  const buildMatch = normalized.match(/^\/build\/([^/]+)$/i)
  if (buildMatch) {
    const slug = decodeSingleSegment(buildMatch[1])
    return slug ? { kind: 'build', slug } : { kind: 'home' }
  }
  const embedMatch = normalized.match(/^\/embed\/([^/]+)$/i)
  if (embedMatch) {
    const slug = decodeSingleSegment(embedMatch[1])
    return slug ? { kind: 'embed_slug', slug } : { kind: 'home' }
  }
  const visitMatch = normalized.match(/^\/visit\/([^/]+)$/i)
  if (visitMatch) {
    const slug = decodeSingleSegment(visitMatch[1])
    return slug ? { kind: 'visit_slug', slug } : { kind: 'home' }
  }
  const userMatch = normalized.match(/^\/@([^/]+)$/)
  if (userMatch) {
    const username = decodeSingleSegment(userMatch[1])
    return username ? { kind: 'visit_user', username } : { kind: 'home' }
  }
  return { kind: 'home' }
}

export function navigateTo(path: string) {
  // Prevent protocol-relative (//evil.com), backslash (/\evil.com), or external URL pushState calls
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) {
    return
  }
  const current = window.location.pathname + window.location.search + window.location.hash
  if (current !== path) {
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
}
